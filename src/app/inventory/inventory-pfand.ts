/**
 * Automatischer Pfand in der Inventur.
 *
 * Ein Artikel verweist über custom_field_1 auf seinen Pfand-Artikel (z. B. DOSCOL002 → 025).
 * Wer den Artikel zählt, zählt den Pfand mit derselben Menge mit, so wie der Warenkorb
 * den Pfand mit derselben Menge hinzufügt.
 *
 * Gespeichert wird nur, was wirklich gezählt wurde (auch von Hand gezählter Pfand).
 * Der automatische Anteil wird jedes Mal aus den gezählten Artikeln berechnet. Wird eine
 * Zählung gelöscht oder geändert, stimmt der Pfand damit von selbst wieder.
 *
 * Stücklisten-Pfand (management_type 3, z. B. 600 = 24x0,25€) hat keinen eigenen Bestand und
 * steht nicht in der Inventurliste. Er wird in Einzelpfand aufgelöst, siehe PFAND_BUNDLES.
 */

export interface PfandLinkedArticle {
  article_number: string;
  category?: string;
  custom_field_1?: string | null;
}

/** Pfand-Artikel und wie oft er je Stück des gezählten Artikels anfällt */
export interface PfandLink {
  pfand: string;
  factor: number;
}

export const PFAND_CATEGORY = 'PFAND';

/** Stücklisten-Pfand → Einzelpfand. Neue Stücklisten-Pfänder hier ergänzen, sonst zählen sie nicht mit. */
export const PFAND_BUNDLES: Readonly<Record<string, PfandLink>> = {
  '048': { pfand: '008', factor: 6 },  // Mehrwegpfand 6x0,08€
  '150': { pfand: '025', factor: 6 },  // Einwegpfand 6x0,25€
  '300': { pfand: '025', factor: 12 }, // Einwegpfand 12x0,25€
  '450': { pfand: '025', factor: 18 }, // Einwegpfand 18x0,25€
  '600': { pfand: '025', factor: 24 }, // Einwegpfand 24x0,25€
};

export function isPfandArticle(article: { category?: string } | undefined): boolean {
  return (article?.category || '').toUpperCase() === PFAND_CATEGORY;
}

/** Artikelnummer → Pfand, nur für Pfand aus derselben Liste */
export function buildPfandLinks(articles: PfandLinkedArticle[]): Map<string, PfandLink> {
  const pfandNumbers = new Set(articles.filter(isPfandArticle).map(a => a.article_number));
  const links = new Map<string, PfandLink>();
  for (const article of articles) {
    const number = (article.custom_field_1 || '').trim();
    if (!number || isPfandArticle(article)) {
      continue;
    }
    // Steht der Pfand selbst in der Liste, hat er eigenen Bestand und wird nicht aufgelöst
    const link = pfandNumbers.has(number) ? { pfand: number, factor: 1 } : PFAND_BUNDLES[number];
    if (link && pfandNumbers.has(link.pfand)) {
      links.set(article.article_number, link);
    }
  }
  return links;
}

/** Pfand-Artikelnummer → Menge, die aus den gezählten Artikeln automatisch dazukommt */
export function computeAutoPfand(links: Map<string, PfandLink>, quantities: Map<string, number>): Map<string, number> {
  const auto = new Map<string, number>();
  quantities.forEach((quantity, articleNumber) => {
    const link = links.get(articleNumber);
    if (link && quantity) {
      auto.set(link.pfand, (auto.get(link.pfand) ?? 0) + quantity * link.factor);
    }
  });
  return auto;
}
