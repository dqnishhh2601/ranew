"""Quality limits fixed on development photographs BEFORE any outcome by quality was looked at (only the
distributions of the measures over the 1,603 development photographs were). Mirrored in integration/constants.ts."""
QUALITY_LIMITS = {
    "minSubjectShortSide": 96,   # px, shorter side of the cat crop after the 1280-px sanitise step
    "minRelSharp": 0.012,        # Laplacian variance relative to the crop's own contrast
    "minFrameP95": 70,           # brightest 5% of the WHOLE frame darker than this: the scene is unlit (not: the cat is dark)
    "maxFrameP5": 170,           # darkest 5% of the whole frame brighter than this: washed out
    "adviseSubjectShortSide": 240,
    "adviseRelSharp": 0.03,
}


def judge(m, lim=QUALITY_LIMITS):
    issues = []
    if m["subjectShortSide"] < lim["minSubjectShortSide"]: issues.append("subject_too_small")
    if m["relSharp"] < lim["minRelSharp"]: issues.append("too_blurred")
    if m["frameP95"] < lim["minFrameP95"]: issues.append("too_dark")
    if m["frameP5"] > lim["maxFrameP5"]: issues.append("washed_out")
    advice = []
    if "subject_too_small" not in issues and m["subjectShortSide"] < lim["adviseSubjectShortSide"]: advice.append("move_closer_or_crop")
    if "too_blurred" not in issues and m["relSharp"] < lim["adviseRelSharp"]: advice.append("hold_steady")
    if "too_dark" not in issues and m["frameP95"] < lim["minFrameP95"] * 2: advice.append("more_light")
    return {"assessable": not issues, "issues": issues, "advice": advice}
