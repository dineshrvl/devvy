import React from 'react';
import JsonDiffView from '@/data/JsonDiffView';

/**
 * Smart JSON Diff: record sets (exports, API dumps, prod vs test) compared regardless of
 * order. Records are matched by an id field, both sides are aligned for reading, and
 * differences are grouped by field. The comparison runs in a Web Worker.
 */
function SmartJSONDiff(props) {
  return <JsonDiffView {...props} variant="records" />;
}

export default SmartJSONDiff;
