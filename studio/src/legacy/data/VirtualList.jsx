import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

/** A windowed list with fixed-height rows: only the visible rows are in the DOM. */
const VirtualList = forwardRef(function VirtualList({ count, rowHeight = 28, render, className = '', overscan = 8 }, ref) {
  const el = useRef(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(400);

  useEffect(() => {
    const node = el.current;
    if (!node) return undefined;
    const measure = () => setHeight(node.clientHeight || 400);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  useImperativeHandle(ref, () => ({
    scrollToIndex(i) {
      const node = el.current;
      if (!node) return;
      const y = i * rowHeight;
      if (y < node.scrollTop) node.scrollTop = y;
      else if (y + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = y + rowHeight - node.clientHeight;
    },
  }), [rowHeight]);

  const first = Math.max(0, Math.floor(top / rowHeight) - overscan);
  const last = Math.min(count, Math.ceil((top + height) / rowHeight) + overscan);
  const rows = [];
  for (let i = first; i < last; i++) rows.push(<div key={i} style={{ position: 'absolute', top: i * rowHeight, left: 0, right: 0, height: rowHeight }}>{render(i)}</div>);

  return (
    <div ref={el} onScroll={(e) => setTop(e.currentTarget.scrollTop)} className={`scroll-thin h-full overflow-auto ${className}`}>
      <div style={{ position: 'relative', height: count * rowHeight }}>{rows}</div>
    </div>
  );
});

export default VirtualList;
