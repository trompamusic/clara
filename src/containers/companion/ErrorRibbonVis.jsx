import React, { Component } from "react";
import { array, memoLast, noteId } from "./featureVisData";

function insertedMarkers(page, timemap, map, result) {
  if (!result) return {};
  const order = page.geometry.visualOrder.filter((id) =>
    Number.isFinite(map[id]?.qstamp),
  );
  const min = map[order[0]]?.qstamp;
  const max = map[order[order.length - 1]]?.qstamp;
  const times = timemap
    .filter((t) => t.qstamp >= min && t.qstamp <= max)
    .sort((a, b) => a.qstamp - b.qstamp);
  const descending = [...times].reverse();
  return Object.fromEntries(
    page.timelinesToVis.map((tl) => {
      const markers = (result[tl] || []).flatMap(({ qstamp, instant }) => {
        if (!(qstamp >= min && qstamp <= max)) return [];
        const before = descending.find((t) => t.qstamp <= qstamp);
        if (!before) return [];
        const after = times.find((t) => t.qstamp >= qstamp);
        const notes = [before, after].flatMap((t) =>
          t ? page.notesForGroup[tl]?.[t.qstamp] || [] : [],
        );
        if (!notes.length) return [];
        const x = notes.reduce((sum, note) => sum + note.x, 0) / notes.length;
        return [{ x, instant, qstamp: String(before.qstamp) }];
      });
      return [tl, markers];
    }),
  );
}

export default class ErrorRibbonVis extends Component {
  state = { result: null, error: null };
  markers = memoLast(insertedMarkers);
  requestId = 0;

  componentDidMount() {
    try {
      this.worker = new window.Worker("/workers/errorRibbonWorker.js?v=2");
      this.worker.onmessage = ({ data }) => {
        if (data.requestId !== this.requestId) return;
        this.setState({
          result: data.result ?? null,
          error: data.error ?? null,
        });
      };
      this.worker.onerror = () => {
        this.worker.terminate();
        this.worker = null;
        this.setState({ result: null, error: "Error ribbon worker failed" });
      };
      this.worker.onmessageerror = () =>
        this.setState({
          result: null,
          error: "Unreadable error ribbon worker response",
        });
      this.submit();
    } catch (error) {
      this.setState({ result: null, error: String(error.message || error) });
    }
  }

  componentDidUpdate(prev) {
    if (
      prev.performanceErrors !== this.props.performanceErrors ||
      prev.instantsByPerfTime !== this.props.instantsByPerfTime ||
      prev.timemapByNoteId !== this.props.timemapByNoteId ||
      prev.instantsByNoteId !== this.props.instantsByNoteId
    )
      this.submit();
  }

  componentWillUnmount() {
    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      this.worker.onmessageerror = null;
      this.worker.terminate();
    }
  }

  submit = () => {
    if (!this.worker) return;
    const requestId = ++this.requestId;
    this.setState({ result: null, error: null });
    try {
      this.worker.postMessage({
        requestId,
        timelinesToVis: Object.keys(this.props.instantsByNoteId),
        performanceErrors: this.props.performanceErrors,
        instantsByPerfTime: this.props.instantsByPerfTime,
        timemapByNoteId: this.props.timemapByNoteId,
      });
    } catch (error) {
      this.setState({ result: null, error: String(error.message || error) });
    }
  };

  render() {
    const {
      pageData: page,
      timemapByNoteId: map,
      currentTimeline,
      performanceErrors,
      makeLine,
      makeRect,
    } = this.props;
    const width = this.props.width || 1280,
      height = this.props.height || 120;
    const markers = this.markers(
      page,
      this.props.timemap,
      map,
      this.state.result,
    );
    const elements = page.geometry.barlines.map((bar, i) =>
      makeLine(
        "barLineAttr",
        null,
        null,
        bar.x,
        0,
        bar.x,
        height,
        "barline-" + i,
        null,
      ),
    );

    [...page.timelinesToVis].sort().forEach((tl, i) => {
      const cls = tl === currentTimeline ? "currentTl" : "";
      const y =
        ((height * 0.9) / page.timelinesToVis.length) * i + 1 + height * 0.2;
      elements.push(
        makeLine(
          cls + " timelineMarker",
          null,
          tl,
          0,
          y,
          width,
          y,
          "timeline-" + tl,
          tl,
        ),
      );
      const deletedIds = new Set(
        array(performanceErrors[tl]?.deleted)
          .flatMap((d) => array(d))
          .map((e) => noteId(e["@id"])),
      );
      deletedIds.forEach((id) => {
        const note = page.geometry.notes[id];
        if (note && Number.isFinite(map[id]?.qstamp))
          elements.push(
            makeRect(
              cls + " deleted",
              map[id].qstamp,
              tl,
              note.x,
              y - 16,
              note.x2 - note.x,
              16,
              "deleted-" + tl + id,
              "deleted point in timeline " + tl,
            ),
          );
      });
      (markers[tl] || []).forEach(({ qstamp, instant, x }, index) => {
        elements.push(
          makeRect(
            cls + " inserted",
            qstamp,
            tl,
            x,
            y,
            12,
            16,
            "inserted-" + tl + index,
            "inserted point in timeline " + tl,
            () => this.props.handleClickSeekToInstant(instant, tl),
          ),
        );
      });
    });
    return (
      <div aria-busy={!this.state.result && !this.state.error}>
        {this.state.error && (
          <div role="alert">Error visualization: {this.state.error}</div>
        )}
        <svg
          id="errorRibbon"
          xmlns="http://www.w3.org/2000/svg"
          width={width}
          height={height}
          transform="scale(1,-1) translate(0, 50)"
        >
          {elements}
        </svg>
      </div>
    );
  }
}
