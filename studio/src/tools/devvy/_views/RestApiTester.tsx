import * as Tooltip from '@radix-ui/react-tooltip';
import { legacyView } from '@/Adapter';
import RestApiTester from '@/components/RestApiTester';

// The screen uses the v2 icon buttons, which need a tooltip provider. The app has one at its
// root; this one makes the view work on its own as well (tests, embedding).
function View(props: Record<string, unknown>) {
  return <Tooltip.Provider delayDuration={350}><RestApiTester {...(props as any)} /></Tooltip.Provider>;
}

export default legacyView(View, 'rest-api-tester', 'REST API Tester');
