import React from "react";
import { ScrollView, Text, View } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { SKP_COLORS, tr } from "@skp/design";
import { StaffProvider, useStaff } from "./context/StaffContext";
import { LoginScreen } from "./screens/LoginScreen";
import { InboxTab, MoreTab, ScheduleTab, TodayTab, WorkTab } from "./screens/Tabs";
import { Card, LoadingState, PrimaryButton, SectionTitle, uiStyles } from "./components/Ui";

const Tab = createBottomTabNavigator();

function RootNavigator() {
  const insets = useSafeAreaInsets();
  const { ready, signedIn, caps, activeRole, setActiveRole, locale, signOut } = useStaff();

  if (!ready) {
    return (
      <View style={[uiStyles.screen, { justifyContent: "center" }]}>
        <LoadingState label="Starting SKP Staff..." />
      </View>
    );
  }
  if (!signedIn) return <LoginScreen />;

  // Explicit mode choice for staff with several roles (no automatic default to full admin!)
  if (!activeRole) {
    const roles = caps?.staffRoles ?? [];
    return (
      <ScrollView style={uiStyles.screen} contentContainerStyle={[uiStyles.content, { paddingTop: 64 }]}>
        <Card>
          <SectionTitle>{tr(locale, "Choose your duty mode", "अपनी ड्यूटी भूमिका चुनें")}</SectionTitle>
          {roles.length === 0 ? (
            <Text style={uiStyles.body}>{tr(locale, "This account has no staff role assigned. Use SKP Family if you are a student or guardian.", "इस खाते को कोई स्टाफ़ भूमिका नहीं दी गई है।")}</Text>
          ) : (
            roles.map((r) => <PrimaryButton key={r} title={r} onPress={() => setActiveRole(r)} />)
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
              route.name === "Today"
                ? "today-outline"
                : route.name === "Schedule"
                  ? "calendar-outline"
                  : route.name === "Work"
                    ? "clipboard-outline"
                    : route.name === "Inbox"
                      ? "mail-outline"
                      : "person-outline";
            return <Ionicons name={name} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen name="Today" component={TodayTab} options={{ title: tr(locale, "Today", "आज"), tabBarButtonTestID: "staff-tab-today" }} />
        <Tab.Screen name="Schedule" component={ScheduleTab} options={{ title: tr(locale, "Schedule", "समयसारिणी"), tabBarButtonTestID: "staff-tab-schedule" }} />
        <Tab.Screen name="Work" component={WorkTab} options={{ title: tr(locale, "Work", "कार्य"), tabBarButtonTestID: "staff-tab-work" }} />
        <Tab.Screen name="Inbox" component={InboxTab} options={{ title: tr(locale, "Inbox", "इनबॉक्स"), tabBarButtonTestID: "staff-tab-inbox" }} />
        <Tab.Screen name="More" component={MoreTab} options={{ title: tr(locale, "More", "अधिक"), tabBarButtonTestID: "staff-tab-more" }} />
      </Tab.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <StaffProvider>
        <RootNavigator />
      </StaffProvider>
    </SafeAreaProvider>
  );
}
