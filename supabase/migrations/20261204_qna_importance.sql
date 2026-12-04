-- ============================================================================
-- QnA: admin-set "Importance" replaces public visitor ratings. Run once in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================
alter table qna_questions add column if not exists importance integer check (importance between 1 and 5);

-- Visitors can no longer rate. The function is removed, so nobody outside the admin can write ratings.
revoke all on function qna_rate(text, uuid, text, int) from anon, authenticated, public;
drop function if exists qna_rate(text, uuid, text, int);
-- Old rating rows stay readable by the admin only (table policy "admin read ratings"). Drop the public stats view:
drop view if exists qna_rating_stats;

-- Optional: carry the old average rating over as the starting importance (only where importance is empty).
update qna_questions q set importance = greatest(1, least(5, round(r.avg_stars)))
from (select target_id, avg(stars) as avg_stars from qna_ratings where target_type = 'question' group by target_id) r
where r.target_id = q.id and q.importance is null;
