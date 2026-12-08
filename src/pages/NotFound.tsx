import { Compass } from 'lucide-react';
import { Empty, LinkButton } from '../components/ui';

export default function NotFound() {
  return (
    <Empty icon={<Compass className="size-10" />} title="Off the track" action={<LinkButton to="/">Back home</LinkButton>}>
      That page does not exist. Let’s get you moving again.
    </Empty>
  );
}
