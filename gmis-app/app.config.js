const projectId = process.env.EAS_PROJECT_ID || process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

module.exports = ({ config }) => {
  const next = { ...config };

  if (!projectId || projectId === "YOUR_EAS_PROJECT_ID") {
    // Do not ship an OTA update URL that points at a nonexistent project.
    delete next.extra;
    next.updates = { enabled: false };
    return next;
  }

  next.extra = {
    ...(next.extra || {}),
    eas: { ...(next.extra?.eas || {}), projectId },
  };
  next.updates = {
    ...(next.updates || {}),
    url: `https://u.expo.dev/${projectId}`,
    enabled: true,
    fallbackToCacheTimeout: 0,
    checkAutomatically: "ON_LOAD",
  };

  return next;
};
