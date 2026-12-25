import React from 'react';
import {StatusBar, View} from 'react-native';

import {DictationScreen} from './src/screens/DictationScreen';

export default function App() {
  return (
    <View style={{flex: 1, backgroundColor: '#fff'}}>
      <StatusBar barStyle="dark-content" />
      <DictationScreen />
    </View>
  );
}
