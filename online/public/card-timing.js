// Shared by the server's bot pacing, the visible card turns and their sounds.
(function(root){
 const timing=Object.freeze({turn:900,mix:900,botGrace:200});
 if(typeof module!=='undefined'&&module.exports)module.exports=timing;
 if(root.document)root.IHCardTiming=timing;
})(typeof window!=='undefined'?window:globalThis);
