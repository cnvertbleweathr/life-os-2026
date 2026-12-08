{#
  union_brief_ctx()

  `union all select …` from every brief_ctx_* model: the core ones below plus each enabled plug's
  brief.context_model, which scripts/link_instance.py writes into brief_ctx_plug_models()
  (dbt/macros/plugs/, gitignored; [] with no instance). The names are refs, so dbt builds them first.
  Every brief_ctx_* model has these columns, in this order.
#}
{% macro union_brief_ctx() %}
    {#- brief_ctx_plug_models is missing until link_instance has run (fresh checkout): no plug models then. -#}
    {%- set plug_models = brief_ctx_plug_models() if brief_ctx_plug_models is defined else [] -%}
    {%- set models = ['brief_ctx_cfb', 'brief_ctx_team_games'] + plug_models -%}
    {%- for m in models %}
    union all
    select domain, ref, item_date, kind, title, url, facts, already_featured, featured_on from {{ ref(m) }}
    {%- endfor %}
{% endmacro %}
