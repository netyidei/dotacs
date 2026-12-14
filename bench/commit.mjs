// Sign-level scoring: the app types a held sign once it has been the output label for holdMs
// with a confidence of at least minConf (same rule as CONFIG.hold in index.html).
export class Committer {
  constructor(holdMs = 700, minConf = 0.45) { this.holdMs = holdMs; this.minConf = minConf; this.label = null; this.since = 0; this.first = undefined; }
  update(rule, conf, t) {
    const label = rule ? rule.say : null;
    if (label !== this.label) { this.label = label; this.since = t; }
    if (!label || (conf ?? 1) < this.minConf) { this.since = t; return; }
    if (this.first === undefined && t - this.since >= this.holdMs) this.first = label;
  }
  get typed() { return this.first ?? null; }   // the first sign the app would type in this trial, or null
}
