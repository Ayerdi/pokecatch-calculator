// Elite boss scaling shared by the Node pipeline (tools/sim/scenarios.mjs) and the
// browser lab (app/src/sim/elite.ts, Mi PC heuristics and the zone page pills).
//
// Build history:
// - Older game.json builds only carry the per-zone power multiplier (`zone.eliteP`)
//   and optionally `zone.eliteHp`. Those numbers already include the old flat
//   [hp, power] knob the extractor found, so the legacy formula is preserved
//   exactly when the build has no `CONFIG.ELITE.BASE`.
// - Current builds (de85f212bf and later) define normal Elite as
//     hp   = BASE.hp    × ELITE_ADJ[species/zone][tier - 1][0] × ELITE.HP[tier]
//     power= BASE.power × ELITE_ADJ[species/zone][tier - 1][1] × ELITE.POWER[tier]
//   with an optional `zone.elite` override by species/tier that replaces the
//   whole value. The flat [hp, power] table in those builds is
//   `LegendZones.ELITE_CHROMA` (the shiny Elite star knob); it is extracted as
//   `zone.eliteChroma` and only used when the chromatic stage is explicit.
//   The bundle keys that table by the FOE species id: raid mega/primal forms
//   (73821, 77191, …) have no entry there, so their chromatic stage scales by
//   [1, 1] — never by the base species' pair. Extracted per form as
//   `zone.eliteChromaByForm[formId]`; forms absent from both tables stay [1, 1].
//
// The extractor normalises the table to `zone.eliteAdj` / `zone.eliteOverride`
// and `config.elite.base`; the helper is the single implementation wired into
// the Node pipeline, the elite lab, Mi PC and the zone page.
export function eliteScaling(zone, tier, cfg, chroma = false) {
  const elite = cfg.elite ?? {};
  const base = elite.base;
  if (base && Number.isFinite(base.hp) && Number.isFinite(base.power)) {
    // A mega/primal raid form runs on its base legend zone but with its OWN
    // ELITE_ADJ entry (extracted as zone.formAdj[formId]); the base species'
    // knob would overstate the boss power by ~30 %. The ELITE_CHROMA lookup
    // is keyed by foe id too: raid forms have no entry there (bundle table
    // verified in b5e3438c97), so a form battle never inherits the base
    // species' chroma pair.
    const bossForm = zone?.forms?.[0];
    let chromaPair = [1, 1];
    if (chroma) {
      const byForm = bossForm != null ? zone?.eliteChromaByForm?.[bossForm] : undefined;
      if (byForm) chromaPair = byForm;
      else if (bossForm == null || bossForm === zone?.species) chromaPair = zone?.eliteChroma ?? [1, 1];
    }
    const [chromaHp, chromaPower] = chromaPair;
    const formAdj = bossForm != null ? zone?.formAdj?.[bossForm] : null;
    const adj = formAdj?.[tier - 1] ?? zone?.eliteAdj?.[tier - 1] ?? [1, 1];
    const override = zone?.eliteOverride?.[tier - 1] ?? null;
    const hp = override?.hp ?? base.hp * (adj[0] ?? 1) * chromaHp * (elite.hp?.[tier] ?? 1);
    const power = override?.power ?? base.power * (adj[1] ?? 1) * chromaPower * (elite.power?.[tier] ?? 1);
    const hpMult = (1 + cfg.enemyHpPerAlly * (cfg.teamSize - 1)) * hp;
    return { hp, power, hpMult };
  }
  // Legacy formula, byte-for-byte the numbers the Lab computed before ELITE.BASE.
  const hp = (zone?.hp ?? cfg.legendZone.HP)
    * (cfg.elite?.hp?.[tier] ?? 1)
    * (zone?.eliteHp ?? 1);
  const power = (zone?.power ?? cfg.legendZone.POWER)
    * (cfg.elite?.power?.[tier] ?? 1)
    * (zone?.eliteP ?? 1);
  const hpMult = (1 + cfg.enemyHpPerAlly * (cfg.teamSize - 1)) * hp;
  return { hp, power, hpMult };
}

// Stage 6 is the shiny version of tier V. Rank, resistance and the player's
// soft cap all stay at 5. Overrides replace (rather than scale) the knobs.
export function eliteBossProfile(zone, stage, cfg) {
  const shiny = stage === 6;
  const rank = shiny ? 5 : stage;
  const { hpMult, power } = eliteScaling(zone, rank, cfg, shiny);
  return { rank, power, options: { level:100, rank, zone:true, hpMult, shiny } };
}
