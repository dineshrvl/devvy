import { legacyView } from '@/Adapter';
import AIChat from '@/components/AIChat';

export default legacyView(AIChat, 'ai-assistant', 'AI Assistant', { embedded: true, isOpen: true });
