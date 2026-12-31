import React from "react";
import { View, Text, ScrollView } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { SKP_COLORS, tr } from "@skp/design";
import { FamilyProvider, useFamily } from "./context/FamilyContext";
import { LoginScreen } from "./screens/LoginScreen";
import { AcademicsTab, HomeTab, InboxTab, MoreTab, TasksTab } from "./screens/Tabs";
import { Card, LoadingState, PrimaryButton, SectionTitle, uiStyles } from "./components/Ui";

const Tab = createBottomTabNavigator();

function RootNavigator() {
  const insets = useSafeAreaInsets();
  const { ready, signedIn, caps, activeMode, setActiveMode, locale, signOut } = useFamily();

  if (!ready) {
    return (
      <View style={[uiStyles.screen, { justifyContent: "center" }]}>
        <LoadingState label="Starting SKP Family..." />
      </View>
    );
  }
  if (!signedIn) return <LoginScreen />;

  // Explicit mode picker if one account legitimately holds BOTH student and guardian grants!
  if (!activeMode) {
    const modes = caps?.familyModes ?? [];
    return (
      <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: 64 }]}>
        <Card>
          <SectionTitle>{tr(locale, "Choose your mode", "अपना मोड चुनें")}</SectionTitle>
          {modes.length === 0 ? (
            <Text style={uiStyles.body}>
              {tr(locale, "This account does not have student or guardian access in SKP Family.", "इस खाते में छात्र या अभिभावक पहुँच नहीं है।")}
            </Text>
          ) : (
            modes.map((m) => (
              <PrimaryButton key={m} title={m === "student" ? tr(locale, "Continue as Student", "छात्र के रूप में") : tr(locale, "Continue as Guardian", "अभिभावक के रूप में")} onPress={() => setActiveMode(m as "student" | "guardian")} />
            ))
          )}
          <PrimaryButton tone="ghost" title={tr(locale, "Sign out", "साइन आउट")} onPress={() => void signOut()} />
        </Card>
      </ScrollView>
    );
  }

  return (
    <NavigationContainer>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarActiveTintColor: SKP_COLORS.navy,
          tabBarInactiveTintColor: SKP_COLORS.muted,
          tabBarStyle: {
            minHeight: 58 + Math.max(insets.bottom, 6),
            height: "auto",
            paddingTop: 6,
            paddingBottom: Math.max(insets.bottom, 8),
          },
          tabBarLabelStyle: { lineHeight: 18, paddingBottom: 2 },
          tabBarIcon: ({ color, size }) => {
            const name =
              route.name === "Home"
                ? "home-outline"
                : route.name === "Academics"
                  ? "book-outline"
                  : route.name === "Tasks"
                    ? "checkbox-outline"
                    : route.name === "Inbox"
                      ? "mail-outline"
                      : "menu-outline";
            return <Ionicons name={name} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen name="Home" component={HomeTab} options={{ title: tr(locale, "Home", "होम"), tabBarButtonTestID: "family-tab-home" }} />
        <Tab.Screen name="Academics" component={AcademicsTab} options={{ title: tr(locale, "Academics", "पढ़ाई"), tabBarButtonTestID: "family-tab-academics" }} />
        <Tab.Screen name="Tasks" component={TasksTab} options={{ title: tr(locale, "Tasks", "कार्य"), tabBarButtonTestID: "family-tab-tasks" }} />
        <Tab.Screen name="Inbox" component={InboxTab} options={{ title: tr(locale, "Inbox", "इनबॉक्स"), tabBarButtonTestID: "family-tab-inbox" }} />
        <Tab.Screen name="More" component={MoreTab} options={{ title: tr(locale, "More", "अधिक"), tabBarButtonTestID: "family-tab-more" }} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <FamilyProvider>
        <RootNavigator />
      </FamilyProvider>
    </SafeAreaProvider>
  );
}
