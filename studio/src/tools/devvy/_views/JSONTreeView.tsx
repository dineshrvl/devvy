import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import JSONTreeView from '@/tools/JSONTreeView';

export default legacyView(withTips(JSONTreeView), 'json-tree-view', 'JSON Tree View');
