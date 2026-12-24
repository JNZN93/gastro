import { evaluateExpression } from './calculator.util';

describe('evaluateExpression', () => {
  it('rechnet Punkt vor Strich', () => {
    expect(evaluateExpression('12*6+3')).toBe(75);
    expect(evaluateExpression('3+12*6-10/5')).toBe(73);
  });

  it('rechnet gleichrangige Operatoren von links nach rechts', () => {
    expect(evaluateExpression('100/5/2')).toBe(10);
    expect(evaluateExpression('10-3-2')).toBe(5);
  });

  it('kann negative Startwerte und Kommazahlen', () => {
    expect(evaluateExpression('-5*3')).toBe(-15);
    expect(evaluateExpression('0.1+0.2')).toBe(0.3);
    expect(evaluateExpression('42')).toBe(42);
  });

  it('meldet Ungültiges als NaN', () => {
    for (const expression of ['', '-', '12*', '5/0', '1.2.3', 'Fehler']) {
      expect(evaluateExpression(expression)).withContext(expression).toBeNaN();
    }
  });
});
