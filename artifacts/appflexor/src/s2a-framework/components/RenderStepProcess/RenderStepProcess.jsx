import { useContext } from "react";
import { AppContext } from "../../../AppContext";
import { ErrorBoundary } from "../../utils/ErrorBoundry";
import RenderC7StepProcessor from "./RenderC7StepProcessor";
import RenderC8StepProcessor from "./RenderC8StepProcessor";

export default function RenderStepProcess() {
    const appContext = useContext(AppContext);
    const taskId = new URLSearchParams(window.location.search).get("taskId");
    const processEngine = String(
        appContext?.tenantSubscription?.process_engine || "CAMUNDA_SEVEN",
    ).toUpperCase();
    const isCamunda8 = processEngine === "CAMUNDA_EIGHT" || processEngine === "CAMUNDA_8";
    return (
        <ErrorBoundary>
            {isCamunda8 ? (
                <RenderC8StepProcessor taskId={taskId} />
            ) : (
                <RenderC7StepProcessor taskId={taskId} />
            )}
        </ErrorBoundary>
    );
}
