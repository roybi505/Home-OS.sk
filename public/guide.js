export function commands(he) {
  return [
    ["/start", he ? "👋 פתיחה ומדריך קצר" : "👋 Welcome and quick guide"],
    ["/list", he ? "📝 מה יש ברשימה" : "📝 See your list"],
    ["/undo", he ? "↩️ ביטול השינוי האחרון שלך" : "↩️ Undo your latest change"],
    ["/languages", he ? "🌐 בחירת עברית או אנגלית" : "🌐 Choose English or Hebrew"],
  ];
}

export function additions(rows, he) {
  const units = he
    ? {kg:"ק״ג", g:"גרם", l:"ל׳", ml:"מ״ל", bottle:"בק׳", pack:"חב׳"}
    : {kg:"kg", g:"g", l:"L", ml:"mL", bottle:"btl", pack:"pk"};
  return rows.map(({name, added, total, unit}) => {
    const amount = n => [Number(n.toFixed(6)), units[unit]].filter(x => x !== undefined).join(" ");
    const line = name + " × " + amount(added);
    return added === total ? line : line + (he ? " (עכשיו " : " (now ") + amount(total) + ")";
  }).join(" · ");
}
