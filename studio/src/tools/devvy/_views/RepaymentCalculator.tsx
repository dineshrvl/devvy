import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import RepaymentCalculator from '@/tools/RepaymentCalculator';

export default legacyView(withTips(RepaymentCalculator), 'repayment-calculator', 'Repayment Calculator');
