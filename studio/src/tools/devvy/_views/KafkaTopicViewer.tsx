import { legacyView } from '@/Adapter';
import KafkaTopicViewer from '@/tools/KafkaTopicViewer';

export default legacyView(KafkaTopicViewer, 'kafka-topic-viewer', 'Kafka Topic Viewer');
