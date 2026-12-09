export type VerovioOptions = Record<
  string,
  string | number | boolean | string[]
>;

export interface TimemapEntry {
  qstamp: number;
  tstamp: number;
  on?: string[];
  off?: string[];
}

export interface VerovioToolkit {
  setOptions(options: VerovioOptions): void;
  loadData(mei: string): boolean;
  redoLayout(): void;
  getPageCount(): number;
  renderToSVG(page: number): string;
  getPageWithElement(id: string): number;
  getMEI(): string;
  renderToTimemap(): TimemapEntry[];
  destroy?(): void;
}

function createDefaultToolkit(): VerovioToolkit {
  const runtime = window.verovio;
  if (typeof runtime?.toolkit !== "function") {
    throw new Error("Verovio runtime is unavailable");
  }
  return new runtime.toolkit();
}

export class ScoreRenderer {
  private readonly toolkit: VerovioToolkit;
  private disposed = false;
  private loaded = false;
  private page = 0;
  private pages = 0;
  private mei = "";
  private timemap: TimemapEntry[] = [];
  private appliedOptions: VerovioOptions = {};

  constructor(toolkit?: VerovioToolkit) {
    this.toolkit = toolkit ?? createDefaultToolkit();
  }

  load(mei: string, options: VerovioOptions) {
    if (this.disposed) throw new Error("ScoreRenderer has been disposed");
    this.toolkit.setOptions(options);
    this.appliedOptions = options;
    if (!this.toolkit.loadData(mei))
      throw new Error("Verovio could not parse the score");
    this.pages = this.toolkit.getPageCount();
    this.mei = this.toolkit.getMEI();
    this.timemap = this.toolkit.renderToTimemap();
    this.loaded = true;
    return this.renderPage(1);
  }

  setOptions(options: VerovioOptions, targetNote?: string | null) {
    this.assertLoaded();
    this.toolkit.setOptions(options);
    this.toolkit.redoLayout();
    this.appliedOptions = options;
    this.pages = this.toolkit.getPageCount();
    const page = targetNote ? this.pageForElement(targetNote) : 0;
    return this.renderPage(page > 0 ? page : this.page);
  }

  renderPage(n: number) {
    this.assertLoaded();
    if (this.pages < 1 || !Number.isFinite(n))
      throw new Error("Invalid score page");
    const page = Math.max(1, Math.min(this.pages, Math.trunc(n)));
    const svg = this.toolkit.renderToSVG(page);
    if (!svg) throw new Error("Verovio could not render the score");
    this.page = page;
    return {
      svg,
      currentPage: page,
      pageCount: this.pages,
      appliedOptions: this.appliedOptions,
      mei: this.mei,
      timemap: this.timemap,
    };
  }

  nextPage() {
    this.assertLoaded();
    if (this.page < this.pages) return this.renderPage(this.page + 1);
  }

  prevPage() {
    this.assertLoaded();
    if (this.page > 1) return this.renderPage(this.page - 1);
  }

  pageForElement(target: string): number {
    this.assertLoaded();
    const id = target.split("#").pop();
    return id ? this.toolkit.getPageWithElement(id) : 0;
  }

  goToNote(target: string) {
    const page = this.pageForElement(target);
    if (page > 0 && page !== this.page) return this.renderPage(page);
  }

  private assertLoaded(): void {
    if (this.disposed) throw new Error("ScoreRenderer has been disposed");
    if (!this.loaded) throw new Error("No score loaded");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (typeof this.toolkit.destroy === "function") this.toolkit.destroy();
  }
}
