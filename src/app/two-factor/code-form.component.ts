import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';

/** Eingabe für den Code aus der Authenticator-App, wahlweise auch für einen Ersatzcode. */
@Component({
  selector: 'app-two-factor-code-form',
  imports: [FormsModule],
  templateUrl: './code-form.component.html',
  styleUrl: './code-form.component.scss',
})
export class TwoFactorCodeFormComponent implements AfterViewInit, OnChanges {
  @Input() allowRecovery = false;
  @Input() submitLabel = 'Bestätigen';
  @Input() cancelLabel = 'Abbrechen';
  @Input() busy = false;
  /** Aus, wenn über dem Feld erst etwas anderes zu sehen sein soll (Handy-Tastatur). */
  @Input() focusOnOpen = true;
  @Input() error: string | null = null;
  @Output() codeSubmitted = new EventEmitter<string>();
  @Output() cancelled = new EventEmitter<void>();

  @ViewChild('field') private field?: ElementRef<HTMLInputElement>;

  code = '';
  useRecovery = false;

  ngAfterViewInit(): void {
    if (this.focusOnOpen) this.focus();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Ein abgelehnter Code gilt nicht noch einmal: Feld leeren für den nächsten.
    if (changes['error']?.currentValue) {
      this.code = '';
      this.focus();
    }
  }

  get complete(): boolean {
    const code = this.code.replace(/[\s-]/g, '');
    return this.useRecovery ? code.length === 8 : /^\d{6}$/.test(code);
  }

  toggleRecovery(): void {
    this.useRecovery = !this.useRecovery;
    this.code = '';
    this.error = null;
    this.focus();
  }

  submit(): void {
    if (this.complete && !this.busy) this.codeSubmitted.emit(this.code.trim());
  }

  private focus(): void {
    setTimeout(() => this.field?.nativeElement.focus());
  }
}
