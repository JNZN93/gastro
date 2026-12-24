/** Rechnet Ausdrücke wie "12*6+3" aus (Punkt vor Strich). NaN, wenn der Ausdruck unvollständig oder ungültig ist. */
export function evaluateExpression(expression: string): number {
  if (!/^-?(\d+\.?\d*|\.\d+)([+\-*/](\d+\.?\d*|\.\d+))*$/.test(expression)) {
    return NaN;
  }

  // Zahlen mit Vorzeichen als Summanden sammeln, * und / sofort mit dem letzten Summanden verrechnen
  const terms: number[] = [];
  for (const [, operator, digits] of expression.matchAll(/([+\-*/]?)([\d.]+)/g)) {
    const value = Number(digits);
    if (operator === '*') {
      terms.push(terms.pop()! * value);
    } else if (operator === '/') {
      terms.push(terms.pop()! / value);
    } else {
      terms.push(operator === '-' ? -value : value);
    }
  }

  const result = terms.reduce((sum, term) => sum + term, 0);
  return Number.isFinite(result) ? Math.round(result * 1000) / 1000 : NaN;
}
