export function command(i) {
  if (
    i.qty !== 1 ||
    !/^[1-9]\d{0,14}$/.test(i.game_id) ||
    !/^[1-9]\d{0,7}$/.test(i.server_id)
  )
    throw Error("IDs");
  let c = i.category,
    n = i.name.trim(),
    op = ".ml",
    p;
  if (c === "🌟 Special Bundle" && n === "Weekly Pass") p = "wp";
  else if (c === "💎 Double Diamond")
    p = new Map([
      ["50+50", "55"],
      ["150+150", "165"],
      ["250+250", "275"],
      ["500+500", "565"],
    ]).get(n);
  else {
    if (
      /^(?:♟️?|🎮|💎)?[ ]*(?:MCGG|Magic Chess:?[ ]*Go[ ]*Go)(?:[ ]+Diamonds?)?$/i.test(
        c.trim(),
      )
    ) {
      op = ".mcgg";
      n = n.replace(/^MCGG +/i, "");
    } else if (["💎 Philippines Diamond", "🇵🇭 Philippines Diamond"].includes(c))
      op = ".mlp";
    else if (c !== "💎 Normal Diamond") throw Error("category");
    p = n
      .match(/^([1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?: *Diamonds?)?$/i)?.[1]
      .replaceAll(",", "");
  }
  if (!p) throw Error("pack");
  return op + " " + i.game_id + " (" + i.server_id + ") " + p;
}
export function nick(j, t) {
  const a = t
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !/^\+[-+]+\+$/.test(x));
  if (a.length !== 7 || a.some((x) => !/^\|.*\|$/.test(x))) return "";
  const rows = a.map((x) => x.slice(1, -1).trim());
  if (
    rows[0].replace(/\s/g, "") !== "UID:" + j.game + "(" + j.zone + ")" ||
    !/^Country\s*:\s*[^|]+$/.test(rows[2])
  )
    return "";
  const flags = new Set(
    rows
      .slice(3)
      .flatMap((x) => x.split("|"))
      .map((x) => x.trim().match(/^([A-Z0-9+]+)\s*:\s*[xv]$/)?.[1]),
  );
  if (
    ![
      "50+50",
      "150+150",
      "250+250",
      "500+500",
      "WEB",
      "MEB",
      "TW",
      "WDP",
    ].every((x) => flags.has(x))
  )
    return "";
  return (
    rows[1]
      .match(
        /^Nick\s*:\s*([^|\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,80})$/,
      )?.[1]
      .trim() || ""
  );
}
export function verify(cmd, t, cost) {
  if (
    !/^=+\s*Transaction Report\s*=+/i.test(t.trim()) ||
    /fail|error|time out|pending|disabled|wrong|wait|cancel|refund|deducted|unsuccessful/i.test(
      t,
    )
  )
    throw Error("unexpected");
  const field = (k) => {
    const a = t
      .split(/\r?\n/)
      .map((x) => x.trim().match(new RegExp("^" + k + " *: *(.*)$", "i")))
      .filter(Boolean);
    if (a.length !== 1 || !a[0][1]) throw Error(k);
    return a[0][1];
  };
  const [, id, z, p] = cmd.split(" "),
    sn = field("SN"),
    amount = field("Amount");
  field("Name");
  field("Time");
  if (
    !/^[A-Za-z0-9-]{6,80}$/.test(sn) ||
    field("UID") !== id + " " + z ||
    !(
      p === "wp" ? ["weekly pass"] : [p, p + " diamond", p + " diamonds"]
    ).includes(field("Order").toLowerCase()) ||
    !/^\d+(?:\.\d+)?$/.test(amount) ||
    !(cost > 0) ||
    Number(amount) !== cost
  )
    throw Error("mismatch");
  return sn;
}
