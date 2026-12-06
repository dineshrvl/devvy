import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import JSONPathFinder from '@/tools/JSONPathFinder';

export default legacyView(withTips(JSONPathFinder), 'json-path-finder', 'JSON Path Finder');
