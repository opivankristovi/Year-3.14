import { SearchX } from 'lucide-react';
import { EmptyState, Button } from '../components';
import { navigate } from '../shell/hashRouter';

export default function NotFoundScreen() {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <EmptyState
        icon={SearchX}
        title="Page not found"
        description="There is no screen at this address."
        action={<Button onPress={() => navigate('/')}>Go to the main menu</Button>}
      />
    </div>
  );
}
