import {useEffect, useState} from 'react';
import {ActivityIndicator, Pressable, Text, View} from 'react-native';
import {NavigationContainer, DarkTheme} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {StatusBar} from 'expo-status-bar';
import {bootstrap, connectToNode} from './services/runtime.ts';
import {useSessionStore} from './stores/session-store.ts';
import {OnboardingFlow} from './ui/screens/onboarding/OnboardingFlow.tsx';
import {ChatScreen} from './ui/screens/ChatScreen.tsx';
import {DiagnosticsScreen} from './ui/screens/DiagnosticsScreen.tsx';
import {SettingsScreen} from './ui/screens/SettingsScreen.tsx';
import {VoiceScreen} from './ui/screens/VoiceScreen.tsx';
import {colors, theme} from './ui/theme.ts';

type RootStackParamList = {
  Chat: undefined;
  Voice: undefined;
  Settings: undefined;
  Diagnostics: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
    primary: colors.accent,
  },
};

export default function App() {
  const [ready, setReady] = useState(false);
  const status = useSessionStore((state) => state.status);

  useEffect(() => {
    void bootstrap().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    // Onboarding must finish before there is anything to connect to.
    if (ready && status === 'ready') void connectToNode();
  }, [ready, status]);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {!ready ? (
        <View style={[theme.screen, {alignItems: 'center', justifyContent: 'center'}]}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : status !== 'ready' ? (
        <OnboardingFlow />
      ) : (
        <NavigationContainer theme={navigationTheme}>
          <Stack.Navigator screenOptions={{headerTitleStyle: {color: colors.text}}}>
            <Stack.Screen
              name="Chat"
              options={({navigation}) => ({
                title: 'Nexus Lite',
                headerRight: () => (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('Settings')}
                    // The stack header does not pad its right accessory on web.
                    style={{paddingLeft: 12, paddingRight: 4}}
                  >
                    <Text style={{color: colors.accent, fontSize: 15}}>Settings</Text>
                  </Pressable>
                ),
              })}
            >
              {({navigation}) => <ChatScreen onOpenVoice={() => navigation.navigate('Voice')} />}
            </Stack.Screen>
            <Stack.Screen name="Voice" component={VoiceScreen} options={{title: 'Voice'}} />
            <Stack.Screen name="Settings" options={{title: 'Settings'}}>
              {({navigation}) => <SettingsScreen onOpenDiagnostics={() => navigation.navigate('Diagnostics')} />}
            </Stack.Screen>
            <Stack.Screen name="Diagnostics" component={DiagnosticsScreen} options={{title: 'Diagnostics'}} />
          </Stack.Navigator>
        </NavigationContainer>
      )}
    </SafeAreaProvider>
  );
}
