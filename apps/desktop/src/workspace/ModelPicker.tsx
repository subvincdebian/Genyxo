import { useEffect } from "react";
import { useWorkspace } from "./app-context";
import { AutoCredits, loadAutoCredits } from "./AutoCredits";
import { ModelMenu } from "./ModelMenu";

export function ModelPicker() {
  const { models, ownModels, model, setModel, openSettings } = useWorkspace();
  useEffect(loadAutoCredits, []);
  return (
    <ModelMenu
      models={models}
      ownModels={ownModels}
      model={model}
      setModel={setModel}
      autoExtra={<AutoCredits />}
      onConnect={() => openSettings("keys")}
    />
  );
}
