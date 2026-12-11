import { parse } from "yaml";

export function skillMetadata(source) {
  const front = source?.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  return front ? parse(front[1]) ?? {} : {};
}

export function skillInvocation(modelInvocable, userInvocable) {
  return { modelInvocable, userInvocable, invocationMode: modelInvocable ? "auto" : userInvocable ? "manual" : "blocked" };
}

export function declaredSkillInvocation(metadata) {
  return skillInvocation(metadata["disable-model-invocation"] !== true, metadata["user-invocable"] !== false);
}
