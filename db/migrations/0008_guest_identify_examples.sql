-- Guests may run Identify on the prepared example photos (never on an upload of their own). Matching reads only
-- reference photos of the caller's neighbourhood, which for a guest is the fictional Yishun dataset, and returns
-- ids and scores, never a vector. Everything that writes still requires a member.
create or replace function api.match_refs(p_query real[], p_model text)
returns table (cat_id uuid, photo_id uuid, similarity double precision)
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare n uuid := api.require_reader();
begin
  return query
    select p.cat_id, p.id, app.dot(e.embedding, p_query)
    from public.photo_embeddings e
    join public.photos p on p.id = e.photo_id
    join public.cats c on c.id = p.cat_id
    where e.neighbourhood_id = n
      and e.state = 'ready'
      and e.model_version = p_model
      and e.dims = array_length(p_query, 1)
      and p.is_reference and p.visibility = 'neighbourhood'
      and c.state = 'active' and c.neighbourhood_id = n;
end $$;
