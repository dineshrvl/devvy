import { legacyView } from '@/Adapter';
import { withTips } from '@/misc/withTips';
import MarkdownVisualizer from '@/tools/MarkdownVisualizer';

export default legacyView(withTips(MarkdownVisualizer), 'markdown-preview', 'Markdown Visualizer');
