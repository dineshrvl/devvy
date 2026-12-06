import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import JSONFilter from '@/tools/JSONFilter';

export default legacyView(withTips(JSONFilter), 'json-filter', 'JSON Filter');
