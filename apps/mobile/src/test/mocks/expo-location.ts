export const PermissionStatus = {
  GRANTED: 'granted',
  DENIED: 'denied',
};

export const Accuracy = {
  BestForNavigation: 6,
};

export async function requestForegroundPermissionsAsync() {
  return { status: PermissionStatus.GRANTED };
}

export async function getCurrentPositionAsync() {
  return {
    coords: {
      latitude: -19.7495,
      longitude: -43.9385,
      heading: 0,
      accuracy: 1.5,
      speed: 18,
    },
    timestamp: 1_000,
  };
}

export async function watchPositionAsync() {
  return {
    remove: () => {},
  };
}
