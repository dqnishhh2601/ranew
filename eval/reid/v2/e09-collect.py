"""Collect the development experiments into one file and one comparison table.
  python eval/reid/v2/e09-collect.py   → docs/evidence/reid-v2/experiments.json, docs/evidence/reid-v2/experiments-table.md
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
from pyenv import EVID, read_json, write_json

part = lambda n: read_json(os.path.join(EVID, "parts", n)) if os.path.exists(os.path.join(EVID, "parts", n)) else None
e01 = part("e01-systems.json")
EXP = {"B0": "B0", "B1": "B1", "B2": "B2", "B3": "B3", "H-": "head (new in this round)"}
table = []
for r in e01["rows"]:
    if "not_run" in r:
        table.append({"experiment": r["id"].split("-")[0], "id": r["id"], "label": r.get("label"), "not_run": r["not_run"]}); continue
    mc = r.get("cross_validated_at_budget")
    p = r["paired_vs_baseline_row"]
    table.append({
        "experiment": "head" if r["id"].startswith("H-") else r["id"].split("-")[0], "id": r["id"], "label": r["label"], "note": r.get("note"),
        "known_queries": r["raw"]["known"], "unknown_queries": r["queries"]["unknown"], "raw_top1": r["raw"]["top1"], "raw_top3": r["raw"]["top3"],
        "at_shipped_thresholds_true_known_suggestions": r["at_shipped_thresholds"]["counts"]["shown_true"], "at_shipped_thresholds_unknown_shown": r["at_shipped_thresholds"]["counts"]["unknown_any_suggestion"],
        "true_known_suggestions_at_unknown_budget_in_sample": r["at_unknown_budget_in_sample"]["true_known_suggestions"], "rate_ci95": r["at_unknown_budget_in_sample"]["ci95_identity_bootstrap"],
        "cross_validated_true_known_rate": mc["rates"]["known_true_suggestion_rate"] if mc else None, "cross_validated_unknown_rate": mc["rates"]["unknown_false_suggestion_rate"] if mc else None,
        "share_of_paired_resamples_better_than_baseline": {"raw_top1": p["raw_top1"]["share_better"], "true_known_at_budget": p["recall_at_budget"]["share_better"]},
        "paired_difference_ci95_vs_baseline": {"raw_top1": p["raw_top1"]["ci95"], "true_known_at_budget": p["recall_at_budget"]["ci95"]},
        "share_of_paired_resamples_better_than_head_row": ({"raw_top1": r["paired_vs_head_row"]["raw_top1"]["share_better"], "true_known_at_budget": r["paired_vs_head_row"]["recall_at_budget"]["share_better"]} if "paired_vs_head_row" in r else None),
        "baseline_on_same_queries": r.get("baseline_on_same_queries"),
    })
out = {
    "what": "Every development experiment of the second recognition round, on the pooled development queries (148 known, 186 unknown; the old 'dev' and 'final' partitions, each scored against its own gallery of about 85 cats, three references per cat).",
    "how_to_read": {"unknown_budget": e01["unknown_budget"], "in_sample": "'at unknown budget (in sample)': the threshold is set on the same queries so that no more unknown queries pass than under the shipped configuration; good for comparing rows, optimistic as a forecast",
                    "cross_validated": "thresholds chosen on half of the identities and counted on the other half, 40 random splits (lib/protocol2.py)", "paired": "identity bootstrap, 1,000 resamples, the row minus the baseline row on the same queries"},
    "comparison_table_B0_to_B3_and_head": table,
    "random_top_k_baseline": e01["random_top_k_baseline"], "shipped_configuration_on_development": {"counts": e01["shipped_counts_on_development"], "rates": e01["shipped_rates_on_development"]},
    "B4_shortlist_rerank": {"head_system": part("e02-rerank.head.json"), "baseline_system": part("e02-rerank.base.json")},
    "B5_decision_model": {"head_system": part("e03-decision.head.json"), "baseline_system": part("e03-decision.base.json")},
    "B6_second_photograph": part("e04-second-photo.json"),
    "gallery_size": part("e05-gallery-size.json"),
    "failure_analysis_and_quality_rule": part("e06-failures.json"),
    "finalist_candidates_before_freeze": part("e08-finalist.json"),
    "latency": read_json(os.path.join(EVID, "latency.json")) if os.path.exists(os.path.join(EVID, "latency.json")) else "see latency.json",
}
write_json(os.path.join(EVID, "experiments.json"), out)
f = lambda v: "" if v is None else (f"{v:.3f}" if isinstance(v, float) else str(v))
lines = ["| id | what | raw top-1 | raw top-3 | known | shipped thresholds: true / unknown shown | true known at budget (in sample) | cross-validated true / unknown rate | P(better than B0): top-1 / at budget |", "|---|---|---|---|---|---|---|---|---|"]
for t in table:
    if "not_run" in t:
        lines.append(f"| {t['id']} | {t.get('label') or ''} | not run: {t['not_run']} | | | | | | |"); continue
    lines.append(f"| {t['id']} | {t['label']}{' (' + t['note'] + ')' if t.get('note') else ''} | {t['raw_top1']} | {t['raw_top3']} | {t['known_queries']} | {t['at_shipped_thresholds_true_known_suggestions']} / {t['at_shipped_thresholds_unknown_shown']} | {t['true_known_suggestions_at_unknown_budget_in_sample']} | {f(t['cross_validated_true_known_rate'])} / {f(t['cross_validated_unknown_rate'])} | {t['share_of_paired_resamples_better_than_baseline']['raw_top1']:.2f} / {t['share_of_paired_resamples_better_than_baseline']['true_known_at_budget']:.2f} |")
with open(os.path.join(EVID, "experiments-table.md"), "w", encoding="utf8", newline="\n") as fh:
    fh.write("# Development comparison table (generated by eval/reid/v2/e09-collect.py)\n\nPooled development queries: 148 known, 186 unknown. Unknown budget: %s of %s unknown queries (%.1f%%), the shipped configuration's own rate. Shipped-threshold columns are only comparable between rows whose scores are plain DINOv2 cosines (not the head rows, not other encoders).\n\n" % (e01["unknown_budget"]["counts"][0], e01["unknown_budget"]["counts"][1], 100 * e01["unknown_budget"]["value"]) + "\n".join(lines) + "\n")
print("experiments.json and experiments-table.md written;", len(table), "rows")
