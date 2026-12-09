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
  expect(toolkit.renderToSVG.mock.calls).toEqual([[1], [2], [3], [1]]);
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
    expect(renderer.pageForElement(target)).toBe(2);
    expect(toolkit.getPageWithElement).toHaveBeenCalledWith("note");
    expect(renderer.pageForElement("absent")).toBe(0);
  },
);

test("falsy loadData and rendering/layout failures propagate", () => {
  const { renderer, toolkit } = loaded();
  toolkit.loadData.mockReturnValue(false);
  expect(() => renderer.load("bad mei", {})).toThrow("parse");
  toolkit.renderToSVG.mockReturnValue("");
  expect(() => renderer.nextPage()).toThrow("render");
  toolkit.setOptions.mockImplementation(() => {
    throw new Error("options failed");
  });
  expect(() => renderer.setOptions({})).toThrow("options failed");
});

test("dispose destroys once and prevents further toolkit calls", () => {
  const { renderer, toolkit } = loaded();
  renderer.dispose();
  renderer.dispose();
  toolkit.loadData.mockClear();
  toolkit.renderToSVG.mockClear();
  for (const operation of [
    () => renderer.load("mei", {}),
    () => renderer.setOptions({}),
    () => renderer.renderPage(1),
    () => renderer.nextPage(),
    () => renderer.prevPage(),
    () => renderer.pageForElement("note"),
  ]) {
    expect(operation).toThrow("ScoreRenderer has been disposed");
  }
  expect(toolkit.destroy).toHaveBeenCalledTimes(1);
  expect(toolkit.loadData).not.toHaveBeenCalled();
  expect(toolkit.renderToSVG).not.toHaveBeenCalled();
});

test("score operations reject use before load", () => {
  const toolkit = fakeToolkit();
  const renderer = new ScoreRenderer(toolkit);
  for (const operation of [
    () => renderer.setOptions({}),
    () => renderer.renderPage(1),
    () => renderer.nextPage(),
    () => renderer.prevPage(),
    () => renderer.pageForElement("note"),
  ]) {
    expect(operation).toThrow("No score loaded");
  }
  expect(toolkit.setOptions).not.toHaveBeenCalled();
  expect(toolkit.renderToSVG).not.toHaveBeenCalled();
  expect(toolkit.getPageWithElement).not.toHaveBeenCalled();
  expect(renderer.load("mei", {}).currentPage).toBe(1);
});

test("dispose tolerates runtimes without destroy", () => {
  const renderer = new ScoreRenderer({ ...fakeToolkit(), destroy: undefined });
  expect(() => renderer.dispose()).not.toThrow();
});
