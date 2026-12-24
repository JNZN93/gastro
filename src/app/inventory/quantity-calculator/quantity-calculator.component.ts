import { Component, EventEmitter, Output } from '@angular/core';
import { evaluateExpression } from './calculator.util';

/** Rechner für die Mengeneingabe, Bedienung wie in der Kommissionierung. */
@Component({
  selector: 'app-quantity-calculator',
  templateUrl: './quantity-calculator.component.html',
  styleUrl: './quantity-calculator.component.scss',
})
export class QuantityCalculatorComponent {
  /** Ergebnis, das in das Mengenfeld übernommen werden soll */
  @Output() applied = new EventEmitter<number>();

  expression = '0';
  hasError = false;
  private hasResult = false;

  get display(): string {
    return this.hasError
      ? 'Fehler'
      : this.expression.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/\./g, ',');
  }

  clear(): void {
    this.expression = '0';
    this.hasError = false;
    this.hasResult = false;
  }

  backspace(): void {
    if (this.hasError) {
      this.clear();
      return;
    }
    const shortened = this.expression.slice(0, -1);
    this.expression = shortened === '' || shortened === '-' ? '0' : shortened;
    this.hasResult = false;
  }

  /** Ziffer oder Komma. Nach einem Ergebnis beginnt damit eine neue Rechnung. */
  pressDigit(key: string): void {
    if (this.hasResult || this.hasError) {
      this.clear();
    }

    const currentNumber = this.expression.match(/[\d.]*$/)![0];
    if (key === '.') {
      if (!currentNumber.includes('.')) {
        this.expression += currentNumber === '' ? '0.' : '.';
      }
    } else if (currentNumber === '0') {
      this.expression = this.expression.slice(0, -1) + key;
    } else {
      this.expression += key;
    }
  }

  /** Rechenzeichen. Nach einem Ergebnis wird damit weitergerechnet. */
  pressOperator(key: string): void {
    if (this.hasError) {
      this.clear();
    }
    this.hasResult = false;

    if (key === '-' && this.expression === '0') {
      this.expression = '-';
    } else if (this.expression === '-') {
      return;
    } else {
      this.expression = this.expression.replace(/[+\-*/]$/, '') + key;
    }
  }

  /** Rechnet aus und liefert das Ergebnis, bei ungültiger Eingabe NaN. */
  calculate(): number {
    const result = evaluateExpression(this.expression);
    this.hasError = Number.isNaN(result);
    this.hasResult = !this.hasError;
    if (this.hasResult) {
      this.expression = String(result);
    }
    return result;
  }

  apply(): void {
    const result = this.calculate();
    if (!this.hasError) {
      this.applied.emit(result);
    }
  }
}
