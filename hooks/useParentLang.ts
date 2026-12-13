"use client";
import { useEffect, useState } from "react";
export function useParentLang(){ const [urdu,setUrdu]=useState(false);
 useEffect(()=>{ const read=()=>setUrdu(localStorage.getItem("edupilot-parent-lang")==="ur"); read(); window.addEventListener("edupilot-parent-lang",read); return ()=>window.removeEventListener("edupilot-parent-lang",read); },[]);
 return { urdu, t:(en:string,ur:string)=>urdu?ur:en };
}
