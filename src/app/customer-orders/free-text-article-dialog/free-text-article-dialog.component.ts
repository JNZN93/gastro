import { AfterViewInit, Component, ElementRef, Inject, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

/** Freitext-Artikel: diver7 = DIVERS 7%, diver19% = DIVERS 19%. „divers7“ ist die umgangssprachliche Schreibweise. */
const FREE_TEXT_ARTICLE_NUMBERS = new Set(['diver7', 'divers7', 'diver19%']);

export function isFreeTextArticle(articleNumber: unknown): boolean {
  return FREE_TEXT_ARTICLE_NUMBERS.has(String(articleNumber ?? '').trim().toLowerCase());
}

export function needsFreeTextArticlePrompt(artikel: { article_number?: string; _freeTextResolved?: boolean } | null | undefined): boolean {
  if (!artikel || artikel._freeTextResolved) {
    return false;
  }
  return isFreeTextArticle(artikel.article_number);
}

export interface FreeTextArticleDialogData {
  articleNumber: string;
  articleText: string;
  quantity: number;
  unit?: string;
}

export interface FreeTextArticleDialogResult {
  articleText: string;
  quantity: number;
}

@Component({
  selector: 'app-free-text-article-dialog',
  imports: [CommonModule, FormsModule, MatDialogModule, MatButtonModule],
  templateUrl: './free-text-article-dialog.component.html',
  styleUrl: './free-text-article-dialog.component.scss'
})
export class FreeTextArticleDialogComponent implements AfterViewInit {
  articleText: string;
  quantity: number;

  @ViewChild('textInput') textInput?: ElementRef<HTMLTextAreaElement>;

  constructor(
    public dialogRef: MatDialogRef<FreeTextArticleDialogComponent, FreeTextArticleDialogResult | undefined>,
    @Inject(MAT_DIALOG_DATA) public data: FreeTextArticleDialogData
  ) {
    this.articleText = data.articleText || '';
    this.quantity = data.quantity;
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      const element = this.textInput?.nativeElement;
      if (!element) {
        return;
      }
      element.focus();
      element.select();
    });
  }

  get canConfirm(): boolean {
    const quantity = Number(this.quantity);
    return this.articleText.trim().length > 0 && Number.isFinite(quantity) && quantity !== 0;
  }

  onTextKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.confirm();
    }
  }

  confirm(): void {
    if (!this.canConfirm) {
      return;
    }
    this.dialogRef.close({
      articleText: this.articleText.trim(),
      quantity: Number(this.quantity)
    });
  }

  cancel(): void {
    this.dialogRef.close();
  }
}
