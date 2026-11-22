/**
 * @format
 */

import React, { useEffect, useState } from 'react';
import { AppRegistry, View } from 'react-native';
import { name as appName } from './app.json';
import { loadBrandTheme } from './src/theme/brand';

// The brand theme (managed from Admin → Theme & Colors → Mobile App) must be set before the
// app's modules are evaluated, so App is required only after it has loaded.
const themeReady = loadBrandTheme();

function Root(props) {
  const [App, setApp] = useState(null);

  useEffect(() => {
    let alive = true;
    themeReady.finally(() => {
      if (alive) setApp(() => require('./App').default);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!App) return <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />;
  return <App {...props} />;
}

AppRegistry.registerComponent(appName, () => Root);
