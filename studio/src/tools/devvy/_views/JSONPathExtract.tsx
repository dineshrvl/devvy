import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import JSONPathExtract from '@/tools/JSONPathExtract';

export default legacyView(withTips(JSONPathExtract), 'json-path-extract', 'JSON Path: Extract');
