import * as Tooltip from '@radix-ui/react-tooltip';
import { legacyView } from '@/Adapter';
import GrpcTester from '@/components/GrpcTester';

// See RestApiTester.tsx for why the provider is here.
function View(props: Record<string, unknown>) {
  return <Tooltip.Provider delayDuration={350}><GrpcTester {...(props as any)} /></Tooltip.Provider>;
}

export default legacyView(View, 'grpc-tester', 'gRPC Tester');
