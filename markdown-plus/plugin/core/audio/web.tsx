import { collect, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { componentOf, Components, useComponent } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { element, enhance, type ElementProps } from "../contract.web.ts";
import { AudioPresentation, Resource, type PlayerProps } from "../embed/contract.web.ts";
import { audioReference, player } from "./spec.ts";
import { Player } from "./player.tsx";
function Sound(props: PlayerProps) {
	const side = useSessionSide();
	return <Player {...props} open={side ? props.open : undefined} />;
}
function Clip({ attributes: { path, mode = "embed", label = path.split("/").at(-1)! }, scope }: ElementProps) {
	const View = useComponent(Resource);
	if (!View || !scope?.session || scope.conversation === undefined) return <span>{label}</span>;
	return <View {...scope} path={path} mode={mode} label={label} viewer="pi.files.sound" Player={Sound} />;
}
export function registerAudio(self: FacetSelf) {
	collect(self, Components, [componentOf(AudioPresentation, Sound)]);
	element(self, { ...player, component: Clip });
	enhance(self, { ...audioReference, component: Clip });
}
