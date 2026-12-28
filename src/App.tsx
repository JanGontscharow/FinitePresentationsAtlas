import { Layout } from './components/Layout';
import { setMathEngine } from './math/engine';
import { AlgorithmPage } from './pages/AlgorithmPage';
import { BrowsePartitionPage } from './pages/BrowsePartitionPage';
import { ConnectPage } from './pages/ConnectPage';
import { DocsPage } from './pages/DocsPage';
import { GroupEntryPage } from './pages/GroupEntryPage';
import { HomePage } from './pages/HomePage';
import { IsomorphismClassPage } from './pages/IsomorphismClassPage';
import { IsomorphismEntryPage } from './pages/IsomorphismEntryPage';
import { PropertyPage } from './pages/PropertyPage';
import { StatisticsPage } from './pages/StatisticsPage';
import { useHashRoute } from './state/router';
import { WorkbenchProvider } from './state/workbenchContext';
import { browserMathEngine } from './workers/workerClient';

// Wire the browser Web Worker + precomputed-bucket engine into the 4 modular contracts
setMathEngine(browserMathEngine);

function AtlasRouterView() {
  const route = useHashRoute();

  let content;
  switch (route.page) {
    case 'home':
      content = <HomePage />;
      break;
    case 'browse':
      content = (
        <BrowsePartitionPage
          maxgen={route.maxgen}
          partition={route.partition}
          locateId={route.locateId}
        />
      );
      break;
    case 'stats':
      content = (
        <StatisticsPage
          initialRank={route.maxgen}
          initialPartition={route.partition}
          initialTotalLength={route.totalLength}
        />
      );
      break;
    case 'group':
      content = <GroupEntryPage id={route.id} />;
      break;
    case 'class':
      content = <IsomorphismClassPage id={route.id} />;
      break;
    case 'iso':
      content = (
        <IsomorphismEntryPage
          sourceId={route.sourceId}
          targetId={route.targetId}
        />
      );
      break;
    case 'connect':
      content = (
        <ConnectPage sourceId={route.sourceId} targetId={route.targetId} />
      );
      break;
    case 'property':
      content = <PropertyPage id={route.id} />;
      break;
    case 'algorithm':
      content = <AlgorithmPage id={route.id} />;
      break;
    case 'docs':
      content = <DocsPage />;
      break;
  }

  return <Layout route={route}>{content}</Layout>;
}

export function App() {
  return (
    <WorkbenchProvider>
      <AtlasRouterView />
    </WorkbenchProvider>
  );
}
