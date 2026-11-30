import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { useController } from './controller.js';

function Dashboard() {
  const controller = useController();
  return <App controller={controller} />;
}

createRoot(document.getElementById('root')).render(<Dashboard />);
