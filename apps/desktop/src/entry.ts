if (import.meta.env.MODE === "fixture" || import.meta.env.MODE === "native-lab")
  void import("./main");
else void import("./workspace/boot");
