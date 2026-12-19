import { createRoot } from 'react-dom/client';
import { Admin } from './Admin';
import './admin.css';

const container = document.getElementById('root');
if (!container) throw new Error('缺少 #root 挂载点');

createRoot(container).render(<Admin />);
