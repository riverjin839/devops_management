import './register';
import { Route } from 'react-router-dom';
import { AssetNotesPage } from './AssetNotesPage';

// <Routes> 의 자식은 <Route> 나 Fragment 여야 해서 컴포넌트가 아니라 엘리먼트로 내보낸다.
export const internalRoutes = (
  <>
    <Route path="/internal/asset-notes" element={<AssetNotesPage />} />
  </>
);
