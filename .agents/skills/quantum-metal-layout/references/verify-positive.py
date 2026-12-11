import json
import sys
from pathlib import Path

import klayout.db as db


def read_layout(path):
    layout = db.Layout()
    layout.read(str(path))
    ghosts = [cell.name for cell in layout.each_cell() if cell.is_ghost_cell()]
    if ghosts:
        raise ValueError("Undefined cell: " + ", ".join(ghosts))
    top = layout.cell("TOP")
    if top is None or not top.is_top():
        raise ValueError("Missing TOP design root")
    return layout, top


def shapes(layout, top, layer, datatype):
    index = layout.find_layer(layer, datatype)
    return db.Region() if index is None else db.Region(top.begin_shapes_rec(index))


def box(dbu, xmin, ymin, xmax, ymax):
    return db.Region(db.Box(*(round(v / dbu) for v in (xmin, ymin, xmax, ymax))))


def within_one_grid_unit(actual, expected):
    return (actual - expected.sized(1)).is_empty() and (expected - actual.sized(1)).is_empty()


def placed_junctions(layout, top):
    template = layout.cell("OQ_JJ")
    placed = db.Region()
    if template is None:
        return 0, placed
    marker = shapes(layout, template, 7, 0)
    if marker.is_empty():
        return 0, placed
    instances = top.begin_instances_rec()
    instances.targets = [template.cell_index()]
    count = 0
    for instance in instances:
        placed += marker.transformed(instance.trans() * instance.inst_trans())
        count += 1
    return count, placed


def read_design(path, polarity):
    layout, top = read_layout(path)
    dbu = layout.dbu
    if abs(dbu - 0.001) > 1e-12:
        raise ValueError(f"Unexpected database unit {dbu} micrometres")
    marker = shapes(layout, top, 7, 0)
    placements, placed_marker = placed_junctions(layout, top)
    marker_points = [(1, -402), (1, -398), (-1, -398), (-1, -399), (0, -399), (0, -402)]
    expected_marker = db.Region(db.Polygon([db.Point(round(x / dbu), round(y / dbu)) for x, y in marker_points]))
    observations = {"dbuUm": dbu, "junctionPlacementsFromTop": placements,
                    "junctionShapesFromTop": marker.count(),
                    "junctionAreaUm2": marker.area() * dbu**2,
                    "junctionPositionAndDirection": within_one_grid_unit(marker, expected_marker),
                    "placedJunctionPositionAndDirection": within_one_grid_unit(placed_marker, expected_marker)}
    if polarity == "diagnostic":
        return observations
    observations["visibleKeepoutAbsent"] = shapes(layout, top, 1, 99).is_empty()
    pads = box(dbu, -200, -380, 200, -300) + box(dbu, -200, -500, 200, -420)
    pad_window = box(dbu, -250, -540, -20, -260) + box(dbu, 20, -540, 250, -260)
    cpw_window = box(dbu, -450, -115, 450, 115)
    openings = box(dbu, -450, 13.5, 450, 19.5) + box(dbu, -450, 29.5, 450, 35.5)
    for x in range(-400, 401, 100):
        for y in (-100, 100):
            openings += box(dbu, x - 12.5, y - 12.5, x + 12.5, y + 12.5)
    far_window = box(dbu, -316, 184, -284, 216)
    far_hole = box(dbu, -312.5, 187.5, -287.5, 212.5)
    if polarity == "positive":
        pad_metal = shapes(layout, top, 1, 10)
        trace_metal = shapes(layout, top, 1, 11)
        ground = shapes(layout, top, 1, 100)
        physical = pad_metal + trace_metal + ground
        observations["maskProjection"] = "1/10 + 1/11 + 1/100"
        observations["cheesedGroundPresent"] = not ground.is_empty()
        windows = pad_window + cpw_window + far_window
        trace = box(dbu, -450, 19.5, 450, 29.5)
        expected_ground = (cpw_window - openings - trace) + (far_window - far_hole)
        for label, actual, expected in [
            ("padsOn1_10", pad_metal, pads & pad_window),
            ("cpwOn1_11", trace_metal, trace),
            ("groundOn1_100", ground, expected_ground),
        ]:
            observations[label] = within_one_grid_unit(actual & windows, expected)
    elif polarity == "negative":
        # Preserve the layer-1 projection used for the pinned SDK's negative control.
        physical = db.Region()
        for idx in layout.layer_indices():
            if layout.get_info(idx).layer == 1:
                physical += db.Region(top.begin_shapes_rec(idx))
        observations["maskProjection"] = "layer 1, all datatypes (excludes 0/0)"
    else:
        raise ValueError(f"Unknown mask polarity: {polarity}")
    physical.merge()
    for label, window, expected_material in [
        ("padBoundaries", pad_window, pads & pad_window),
        ("straightCpwAndUntrimmedHoleGrid", cpw_window, cpw_window - openings),
        ("offKeepoutHole", far_window, far_window - far_hole),
    ]:
        expected = expected_material if polarity == "positive" else window - expected_material
        actual = physical & window
        observations[label] = within_one_grid_unit(actual, expected)
        observations[label + "DifferenceUm2"] = (actual ^ expected).area() * dbu**2
    return observations


def geometry_failures(observations):
    failures = [name for name, value in observations.items() if value is False]
    count = observations["junctionPlacementsFromTop"]
    if count != 1:
        failures.append(f"expected one placed junction, found {count}")
    markers = observations["junctionShapesFromTop"]
    if markers != 1:
        failures.append(f"expected one 7/0 marker, found {markers}")
    return failures


def main(path):
    try:
        measurements = read_design(path, "positive")
        failures = geometry_failures(measurements)
    except (ValueError, RuntimeError, OSError) as exc:
        measurements = {}
        failures = [str(exc)]
    print(json.dumps({"measurements": measurements, "failures": failures,
                      "scientificValidation": "not_evaluated"}, indent=2))
    return bool(failures)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Check the positive GDS from this fixed transmon/CPW example.")
    parser.add_argument("gds", type=Path)
    sys.exit(main(parser.parse_args().gds))
