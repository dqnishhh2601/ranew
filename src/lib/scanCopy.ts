// Words about photo matching that must stay in step with the measured results. Two separate tests of the matcher
// that is switched on, each on cats it had never seen: the December release test (17 of 73 known cats offered their
// true match; 10 of 93 unknown cats wrongly offered one) and the second-round holdout in
// docs/evidence/reid-v2/report.md (9 of 46; 2 of 36). Together 26 of 119 and 12 of 129.
// One place, so the screens cannot drift from the evidence.
export const SCAN_STATUS_LABEL = "Experimental";
export const SCAN_HONESTY =
  "Photo matching is experimental. Tested on cats it had never seen, it offered the right cat for about 1 in 5 photos of known cats, and wrongly offered a match for about 1 in 10 new cats. Treat a suggestion as a place to start comparing markings.";
