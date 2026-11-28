import { Redirect, Route, Router, Switch } from 'wouter';
import { LiveAnnouncer, ToastProvider } from './components';
import { DesktopBridge } from './desktop/DesktopBridge';
import { notFound, routes, settingsHome } from './routes';
import { useHashLocation, useHashSearch } from './shell/hashRouter';
import { RouteFrame } from './shell/RouteFrame';

export default function App() {
  return (
    <LiveAnnouncer>
      <ToastProvider>
        <Router hook={useHashLocation} searchHook={useHashSearch} hrefs={useHashLocation.hrefs}>
          <DesktopBridge />
          <Switch>
            {routes.flatMap((def) =>
              def.paths.map((path) => (
                <Route key={path} path={path}>
                  <RouteFrame def={def} />
                </Route>
              )),
            )}
            <Route path="/settings">
              <Redirect to={settingsHome} replace />
            </Route>
            <Route>
              <RouteFrame def={notFound} />
            </Route>
          </Switch>
        </Router>
      </ToastProvider>
    </LiveAnnouncer>
  );
}
