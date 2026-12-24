-- 0005: two more content-free counters for the impact plan.
--   repeat_feed_warning_shown  — the log form told someone that another neighbour fed this cat in the last 3 hours
--   repeat_feed_logged_anyway  — they saved a feeding regardless (checked again on the server at save time)
-- These count what people did on screen. They say nothing about whether a cat was overfed.
alter table public.metric_events drop constraint metric_events_name_check;
alter table public.metric_events add constraint metric_events_name_check check (name in (
  'identify_started', 'identify_candidates', 'identify_no_match', 'identify_confirmed', 'identify_none_of_these',
  'identify_photo_saved', 'smartlog_parsed', 'smartlog_saved', 'smartlog_voice', 'summary_ai', 'summary_template',
  'bio_drafted', 'bio_approved', 'caption_suggested', 'caption_used', 'report_helper_used', 'report_submitted',
  'follow_up_claimed', 'photo_shared', 'repeat_feed_warning_shown', 'repeat_feed_logged_anyway'));
