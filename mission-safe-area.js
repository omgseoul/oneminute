/* Older Calendar APKs draw the WebView under Android's system bars.
   Calendar 1.5.2+ reserves real system/cutout insets in its native container. */
(()=>{
 const bridge=window.OMSCalendarAndroid;
 if(!bridge)return;
 let handled=false;
 try{handled=bridge.usesNativeSafeArea?.()===true;}catch(_){}
 document.documentElement.classList.add(handled?'native-safe-area':'calendar-legacy-safe-area');
})();
