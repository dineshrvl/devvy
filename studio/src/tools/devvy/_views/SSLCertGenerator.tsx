import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import SSLCertGenerator from '@/tools/SSLCertGenerator';

export default legacyView(withTips(SSLCertGenerator), 'ssl-cert-generator', 'SSL Certificate Generator');
