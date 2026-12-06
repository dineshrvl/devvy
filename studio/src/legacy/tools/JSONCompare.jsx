import React from 'react';
import JsonDiffView from '@/data/JsonDiffView';

/**
 * JSON Compare: two documents compared as written (arrays by position), with a text diff,
 * a list of structural differences, and JSON Patch / Merge Patch output.
 * The comparison runs in a Web Worker.
 */
function JSONCompare(props) {
  return <JsonDiffView {...props} variant="document" />;
}

export default JSONCompare;
