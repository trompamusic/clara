/** @jest-environment node */
import { ScoreRenderer } from "./ScoreRenderer";
import { fakeToolkit } from "./testToolkit";

function loaded() {
  const toolkit = fakeToolkit();
  const renderer = new ScoreRenderer(toolkit);
  const firstPage = renderer.load("mei", {});
  return { toolkit, renderer, firstPage };
}

test("paging clamps to the score and skips rendering at a boundary", () => {
  const { renderer, toolkit } = loaded();
  expect(renderer.prevPage()).toBeUndefined();
  expect(renderer.nextPage()?.currentPage).toBe(2);
  expect(renderer.renderPage(100).currentPage).toBe(3);
  expect(renderer.nextPage()).toBeUndefined();
  expect(renderer.renderPage(-10).svg).toContain('data-page="1"');
  expect(toolkit.renderToSVG).toHaveBeenCalledTimes(4);
});

test("relayout clamps the page and retains the score data", () => {
  const { renderer, toolkit, firstPage } = loaded();
  renderer.renderPage(3);
  toolkit.getPageCount.mockReturnValue(1);
  const page = renderer.setOptions({ breaks: "line" });
  expect(page.pageCount).toBe(1);
  expect(page.currentPage).toBe(1);
  expect(page.mei).toBe(firstPage.mei);
  expect(page.timemap).toBe(firstPage.timemap);
  expect(toolkit.getMEI).toHaveBeenCalledTimes(1);
  expect(toolkit.renderToTimemap).toHaveBeenCalledTimes(1);
});

test.each(["note", "#note", "https://score#note"])(
  "normalizes %s for note lookup",
  (target) => {
    const { renderer, toolkit } = loaded();
    renderer.pageForElement(target);
    expect(toolkit.getPageWithElement).toHaveBeenCalledWith("note");
  },
);

test("failed parsing and empty SVG output raise score errors", () => {
  const { renderer, toolkit } = loaded();
  toolkit.loadData.mockReturnValue(false);
  expect(() => renderer.load("bad mei", {})).toThrow("parse");
  toolkit.renderToSVG.mockReturnValue("");
  expect(() => renderer.nextPage()).toThrow("render");
});

test("disposing twice releases the toolkit once and prevents rendering", () => {
  const { renderer, toolkit } = loaded();
  renderer.dispose();
  renderer.dispose();
  expect(toolkit.destroy).toHaveBeenCalledTimes(1);
  expect(() => renderer.renderPage(1)).toThrow("disposed");
});
