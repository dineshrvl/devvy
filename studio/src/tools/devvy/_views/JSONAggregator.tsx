import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import JSONAggregator from '@/tools/JSONAggregator';

export default legacyView(withTips(JSONAggregator), 'json-aggregator', 'JSON Aggregator');
