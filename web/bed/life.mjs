export function startLife(bed) {
  const { world, change } = bed, told = [], t0 = Date.now();
  const say = (kind, shown) => told.push({ at: Date.now(), kind, shown });
  let n = 0;
  const pick = (want) => {
    for (const q of [1, 2, 3, 0, 4, 5, 6]) {
      const index = world.index(q), hit = Object.entries(world.forms.get(index).august_index.issues).find(([, v]) => want(v));
      if (hit) return [index, hit[0]];
    }
    throw new Error("the bed has no new issue left");
  };
  const events = {
    tick: () => { change("@arias", ["arias", world.others[(n * 7) % world.others.length]], { active_at: Date.now(), ctx: 1000 + n }); say("a figaro not shown was active", false); },
    seat: () => { change("@arias", ["arias", world.seats[n % world.seats.length]], { active_at: Date.now(), ctx: 2000 + n }); say("a seat's figaro was active", false); },
    state: () => { const k = world.seats[1 + (n % 5)], was = world.forms.get("@arias").arias[k].state; change("@arias", ["arias", k], { state: was === "active" ? "idle" : "active" }); say("a seat's word changed", true); },
    claim: () => { const [index, id] = pick((v) => v.state === "NEW"); change(index, ["august_index", "issues", id], { state: "CLAIMED", holder: { role: { name: "Seat 4" } }, until: new Date(Date.now() + 36e5).toISOString() }); say("a claim in a folded queue", false); },
    close: () => { const [index, id] = pick((v) => v.state === "NEW"); change(index, ["august_index", "issues", id], { state: "CLOSED", result: "DONE" }); say("a queue's count changed", true); },
  };
  const timer = setInterval(() => { n++; events[n % 20 === 0 ? "close" : n % 14 === 0 ? "claim" : n % 8 === 0 ? "state" : n % 3 === 0 ? "seat" : "tick"](); }, 250);
  return { told, stop: () => clearInterval(timer), t0 };
}
