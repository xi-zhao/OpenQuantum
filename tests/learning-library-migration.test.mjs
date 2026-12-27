import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { migrateLearningLibrary, migrateLearningFolders } from "../src/learning/library-migration.mjs";

function fixture() {
  const document = { stage: { id: "course", name: "Edited classroom" }, scenes: [{ narration: "User's edit" }] };
  const documents = new Map(), sessions = new Map(), copied = [], values = new Map();
  let fail = false;
  const input = {
    local: { async listDocuments() { return [{ id: "course" }]; }, async loadDocument() { return document; } },
    remote: { async loadDocument(id) { return documents.get(id); }, async saveDocument(value) { documents.set(value.stage.id, structuredClone(value)); } },
    learner: "learner",
    markers: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
    localRuntime: {
      async listSessions() { return [{ id: "quiz", stageId: "course", learnerKey: "learner", kind: "quizAttempt", status: "completed", updatedAt: "original-time", runtimeDslVersion: "1" }]; },
      async listRecords() { return [{ id: "answer", sessionId: "quiz", seq: 0, payload: { correct: true } }, { id: "report", sessionId: "quiz", seq: 1, payload: { score: 1 } }]; },
    },
    remoteRuntime: {
      async getSession(id) { return sessions.get(id); },
      async createSession(value) { assert.equal(value.status, "active"); sessions.set(value.id, value); },
      async listRecords() { return copied; },
      async appendRecord(value, options) {
        if (fail && value.id === "report") throw new Error("connection lost");
        assert.equal(options.expectedLastSeq, copied.length ? copied.length - 1 : null);
        assert.equal(Object.hasOwn(value, "seq"), false);
        copied.push({ ...value, seq: copied.length });
      },
      async setSessionStatus(id, status, time, options) {
        assert.equal(options.expectedLastSeq, copied.length ? copied.length - 1 : null);
        Object.assign(sessions.get(id), { status, updatedAt: time });
      },
    },
  };
  return { input, document, documents, sessions, copied, setFailure: (value) => { fail = value; } };
}

test("migration copies edited documents and quiz history without destroying the browser recovery copy", async () => {
  const f = fixture();
  await migrateLearningLibrary(f.input);
  assert.deepEqual(f.documents.get("course"), f.document);
  assert.equal(f.copied[1].payload.score, 1);
  assert.equal(f.sessions.get("quiz").status, "completed");
  assert.equal(f.sessions.get("quiz").updatedAt, "original-time");
  f.documents.delete("course");
  await migrateLearningLibrary(f.input);
  assert.equal(f.documents.has("course"), false, "do not resurrect a course deleted after migration");
  assert.equal(f.document.scenes[0].narration, "User's edit");
});

test("an interrupted copy resumes without replacing a newer document or duplicating learning records", async () => {
  const f = fixture(); f.setFailure(true);
  await assert.rejects(migrateLearningLibrary(f.input), /connection lost/);
  assert.equal(f.copied.length, 1);
  f.documents.get("course").stage.name = "New server edit";
  f.setFailure(false);
  await migrateLearningLibrary(f.input);
  assert.equal(f.documents.get("course").stage.name, "New server edit");
  assert.equal(f.copied.length, 2);
  assert.equal(f.sessions.get("quiz").status, "completed");
});

test("a diverged server history is preserved and rejects automatic replay", async () => {
  const f = fixture(); f.setFailure(true);
  await assert.rejects(migrateLearningLibrary(f.input));
  f.copied[0].id = "new-server-record";
  f.setFailure(false);
  await assert.rejects(migrateLearningLibrary(f.input), /新的学习记录/);
  assert.equal(f.copied.length, 1);
});

test("folder migration retains grouping and the recovery copy without recreating deleted folders", async () => {
  const values = new Map(), folders = [{ id: "old", name: "Quantum", order: 0 }], memberships = [{ stageId: "course", folderId: "old" }];
  const server = [];
  const input = { folders, memberships, markers: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
    remote: { async list() { return [...server]; }, async create(name) { const folder = { id: "new", name }; server.push(folder); return folder; } },
    async setMembership(id, folderId) { memberships.find((item) => item.stageId === id).folderId = folderId; },
  };
  await migrateLearningFolders(input);
  assert.equal(memberships[0].folderId, "new");
  assert.equal(JSON.parse([...values.values()][0]).memberships[0].folderId, "old");
  assert.equal(folders[0].id, "old");
  server.length = 0;
  await migrateLearningFolders(input);
  assert.equal(server.length, 0);
});

test("an interrupted folder migration preserves a course moved by the user", async () => {
  const values = new Map(), memberships = [{ stageId: "course", folderId: "old" }];
  let fail = true;
  const input = { folders: [{ id: "old", name: "Quantum", order: 0 }], memberships,
    markers: { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) },
    remote: { async list() { return [{ id: "existing", name: "Quantum" }]; }, async create() { assert.fail("reuse existing folder"); } },
    async setMembership() { if (fail) throw new Error("interrupted"); assert.fail("preserve the user's new grouping"); },
  };
  await assert.rejects(migrateLearningFolders(input), /interrupted/);
  memberships[0].folderId = "other";
  fail = false;
  await migrateLearningFolders(input);
  assert.equal(memberships[0].folderId, "other");
});

async function loadBridgeTab(fixtureKey, tabTag) {
  const bridgePath = fileURLToPath(new URL("../runtime/openquantum/openmaic-ui/bridge.tsx", import.meta.url));
  const access = `globalThis.${fixtureKey}`;
  const stubs = {
    "@/lib/utils/stage-storage": `
      export const loadStageData = (id) => ${access}.loadStageData(id);
      export const saveStageData = (id, data, epoch) => ${access}.saveStageData(id, data, epoch);
      export const listFolders = async () => [];
      export const createFolder = async (name) => ({ id: name, name });
      export const setStageFolder = async () => {};
    `,
    "@/lib/i18n": "export const getClientTranslation = (key) => key;",
    "@/lib/utils/database": "export const db = { folders: { toArray: async () => [] }, stageFolders: { toArray: async () => [] } };",
    "@/lib/utils/deleted-stages": `export const stageDeletionEpoch = (id) => ${access}.stageDeletionEpoch(id);`,
    "@openmaic/storage": "export class BrowserRuntimeStore {}",
    "@/lib/document-store/store": "export const getDocumentStore = () => ({});",
    "@/lib/runtime/store": "export const getRuntimeStore = () => ({});",
    "@/lib/persistence/bootstrap": "export const getPersistenceLearnerKey = async () => 'learner';",
    "@/lib/runtime/payload-validators": "export const APP_RUNTIME_PAYLOAD_VALIDATORS = {};",
    "@/lib/openquantum-library-migration.mjs": "export const migrateLearningLibrary = async () => {}; export const migrateLearningFolders = async () => {};",
  };
  const built = await build({
    entryPoints: [bridgePath],
    bundle: true,
    platform: "browser",
    format: "esm",
    write: false,
    logLevel: "silent",
    define: {
      "process.env.NEXT_PUBLIC_OPENQUANTUM_EMBED": '"1"',
      "process.env.NEXT_PUBLIC_OPENQUANTUM_PARENT_ORIGIN": '"http://localhost:3000"',
      "process.env.NEXT_PUBLIC_PERSISTENCE": '"0"',
    },
    plugins: [{
      name: "bridge-fixture",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, (args) =>
          Object.hasOwn(stubs, args.path) ? { path: args.path, namespace: "stub" } : undefined);
        builder.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path], loader: "js" }));
      },
    }],
  });
  const source = `${built.outputFiles[0].text}\n// tab=${tabTag}\n`;
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function createBridgeEnvironment({ courses, withLocks = true }) {
  const storage = new Map();
  const stages = new Map();
  const deletionEpochs = new Map();
  const messageListeners = new Set();
  const lockQueues = new Map();
  let saveCalls = 0;
  let onAfterSave;
  const parentWindow = {
    postMessage(payload) {
      queueMicrotask(() => {
        for (const listener of [...messageListeners]) {
          listener({
            source: parentWindow,
            origin: "http://localhost:3000",
            data: { channel: payload.channel, type: "response", requestId: payload.requestId, result: courses },
          });
        }
      });
    },
  };
  const fakeWindow = {
    parent: parentWindow,
    addEventListener(type, fn) { if (type === "message") messageListeners.add(fn); },
    removeEventListener(type, fn) { if (type === "message") messageListeners.delete(fn); },
  };
  const fakeLocalStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
  };
  const locks = {
    request(name, callback) {
      const prior = lockQueues.get(name) ?? Promise.resolve();
      const next = prior.then(() => callback());
      lockQueues.set(name, next.catch(() => {}));
      return next;
    },
  };
  const deleteCourse = (id) => {
    stages.delete(id);
    deletionEpochs.set(id, (deletionEpochs.get(id) ?? 0) + 1);
  };
  const fixture = {
    stages,
    storage,
    deleteCourse,
    get saveCalls() { return saveCalls; },
    setOnAfterSave(fn) { onAfterSave = fn; },
    async loadStageData(id) { return stages.get(id) ?? null; },
    stageDeletionEpoch(id) { return deletionEpochs.get(id) ?? 0; },
    async saveStageData(id, data, expectedEpoch) {
      saveCalls++;
      if ((deletionEpochs.get(id) ?? 0) !== expectedEpoch) return "deleted";
      stages.set(id, data);
      await onAfterSave?.(id);
      return null;
    },
  };
  const originals = {
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  Object.defineProperty(globalThis, "window", { value: fakeWindow, configurable: true, writable: true });
  Object.defineProperty(globalThis, "localStorage", { value: fakeLocalStorage, configurable: true, writable: true });
  Object.defineProperty(globalThis, "navigator", { value: withLocks ? { locks } : {}, configurable: true, writable: true });
  const restore = () => {
    for (const [name, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  };
  return { fixture, restore };
}

test("concurrent tabs synchronize Harness imports under navigator.locks and never resurrect a deleted course", async (t) => {
  const fixtureKey = "__openquantumBridgeConcurrentFixture";
  const course = {
    id: "course-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    document: { stage: { name: "Quantum Bell State" }, scenes: [{ id: "scene-1", title: "Intro" }] },
  };
  const env = createBridgeEnvironment({ courses: [course], withLocks: true });
  globalThis[fixtureKey] = env.fixture;
  t.after(() => { env.restore(); delete globalThis[fixtureKey]; });

  const tab1 = await loadBridgeTab(fixtureKey, `tab1-${Date.now()}`);
  const tab2 = await loadBridgeTab(fixtureKey, `tab2-${Date.now()}`);

  // User deletes course-1 right after Tab 1 finishes saving it, while Tab 2 is waiting on the lock.
  let deleted = false;
  env.fixture.setOnAfterSave((id) => {
    if (!deleted) {
      deleted = true;
      env.fixture.deleteCourse(id);
    }
  });

  await Promise.all([tab1.syncQuantumLibrary(), tab2.syncQuantumLibrary()]);
  assert.equal(env.fixture.saveCalls, 1, "Tab 2 must see importedKey after acquiring the lock and skip importCourse");
  assert.equal(env.fixture.stages.has("course-1"), false, "deleted course must never be resurrected by a concurrent tab");
  assert.deepEqual(JSON.parse(env.fixture.storage.get("openquantum:imported-classrooms:v1")), ["course-1"]);
});

test("bridge import falls back cleanly without navigator.locks and re-reads importedKey per course", async (t) => {
  const fixtureKey = "__openquantumBridgeFallbackFixture";
  const courses = [
    { id: "course-a", createdAt: "2026-01-01T00:00:00.000Z", document: { stage: { name: "A" }, scenes: [{ id: "s1" }] } },
    { id: "course-b", createdAt: "2026-01-01T00:00:00.000Z", document: { stage: { name: "B" }, scenes: [{ id: "s2" }] } },
  ];
  const env = createBridgeEnvironment({ courses, withLocks: false });
  globalThis[fixtureKey] = env.fixture;
  t.after(() => { env.restore(); delete globalThis[fixtureKey]; });

  const tab = await loadBridgeTab(fixtureKey, `fallback-${Date.now()}`);
  // While course-a is being saved, a peer tab records course-b as already imported and deletes it.
  env.fixture.setOnAfterSave((id) => {
    if (id === "course-a") {
      env.fixture.storage.set("openquantum:imported-classrooms:v1", JSON.stringify(["course-b"]));
    }
  });

  await tab.syncQuantumLibrary();
  assert.equal(env.fixture.stages.has("course-a"), true);
  assert.equal(env.fixture.stages.has("course-b"), false, "fresh localStorage read must skip course-b recorded by peer");
  assert.deepEqual(
    JSON.parse(env.fixture.storage.get("openquantum:imported-classrooms:v1")).sort(),
    ["course-a", "course-b"],
    "persisting course-a must merge with existing importedKey entries",
  );
});
