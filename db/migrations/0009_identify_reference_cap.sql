-- Identify compares a new photograph with at most three approved reference photographs per cat.
--
-- Why: a cat's score is its best reference. With every reference admitted, a cat that has many photographs wins
-- more often by chance than a cat that has one (measured in the recognition evaluation, docs/evidence/reid/
-- recommendation.md: the well-photographed half took 76% of wrong first ranks). The thresholds in
-- src/lib/identify.ts were set and tested with this cap, so the two must change together.
--
-- Which three: the oldest approved references that are comparable right now (same encoder version, ready, shared,
-- cat active). A reference that is held, removed or un-marked drops out and the next one takes its place.
-- Scope is unchanged: the caller's own neighbourhood only, ids and scores only, never a vector.
create or replace function api.match_refs(p_query real[], p_model text)
returns table (cat_id uuid, photo_id uuid, similarity double precision)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_reader();
begin
  return query
    select r.cat_id, r.photo_id, app.dot(r.embedding, p_query)
    from (
      select p.cat_id, p.id as photo_id, e.embedding,
             row_number() over (partition by p.cat_id order by p.created_at, p.id) as k
      from public.photo_embeddings e
      join public.photos p on p.id = e.photo_id
      join public.cats c on c.id = p.cat_id
      where e.neighbourhood_id = n
        and e.state = 'ready'
        and e.model_version = p_model
        and e.dims = array_length(p_query, 1)
        and p.is_reference and p.visibility = 'neighbourhood'
        and c.state = 'active' and c.neighbourhood_id = n
    ) r
    where r.k <= 3;
end $$;
