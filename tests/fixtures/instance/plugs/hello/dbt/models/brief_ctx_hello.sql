-- Test plug context for the morning brief: one row, same columns as every brief_ctx_* model.
select
    'hello'                       as domain,
    'hello:1'                     as ref,
    current_date                  as item_date,
    'greeting'                    as kind,
    'Hello from a plug'           as title,
    cast(null as varchar)         as url,
    '{}'::json                    as facts,
    cast(null as boolean)         as already_featured,
    cast(null as date)            as featured_on
