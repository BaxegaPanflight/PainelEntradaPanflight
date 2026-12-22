// Nota e evento inventados: empresas, chave e valores não existem.
export const KEY = "35261299888777000166550010000012341000012345"

export const NFE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe${KEY}" versao="4.00">
<ide><cUF>35</cUF><natOp>VENDA</natOp><mod>55</mod><serie>1</serie><nNF>1234</nNF><dhEmi>2026-12-10T09:30:00-03:00</dhEmi></ide>
<emit><CNPJ>99888777000166</CNPJ><xNome>FORNECEDOR FICTÍCIO &amp; CIA LTDA</xNome><xFant>FICTÍCIO</xFant><enderEmit><xMun>São Paulo</xMun><UF>SP</UF></enderEmit><IE>111222333444</IE></emit>
<dest><CNPJ>11222333000181</CNPJ><xNome>EMPRESA TESTE</xNome></dest>
<det nItem="1"><prod><cProd>P1</cProd><xProd>PARAFUSO TESTE</xProd><NCM>73181500</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>10.0000</qCom><vUnCom>100.0000000000</vUnCom><vProd>1000.00</vProd><xPed>4581</xPed></prod>
<imposto><ICMS><ICMS10><orig>0</orig><CST>10</CST><vBC>500.00</vBC><pICMS>18.00</pICMS><vICMS>90.00</vICMS><vBCST>600.00</vBCST><pICMSST>18.00</pICMSST><vICMSST>20.00</vICMSST></ICMS10></ICMS><IPI><cEnq>999</cEnq><IPITrib><CST>50</CST><vBC>1000.00</vBC><pIPI>5.00</pIPI><vIPI>50.00</vIPI></IPITrib></IPI><PIS><PISAliq><CST>01</CST><vBC>1000.00</vBC><pPIS>1.65</pPIS><vPIS>16.50</vPIS></PISAliq></PIS><COFINS><COFINSAliq><CST>01</CST><vBC>1000.00</vBC><pCOFINS>7.60</pCOFINS><vCOFINS>76.00</vCOFINS></COFINSAliq></COFINS></imposto></det>
<det nItem="2"><prod><cProd>P2</cProd><xProd>PORCA TESTE</xProd><NCM>73181600</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>5.0000</qCom><vUnCom>16.0000000000</vUnCom><vProd>80.00</vProd></prod>
<imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><IPI><cEnq>999</cEnq><IPINT><CST>53</CST></IPINT></IPI><PIS><PISNT><CST>07</CST></PISNT></PIS><COFINS><COFINSNT><CST>07</CST></COFINSNT></COFINS></imposto><infAdProd>obs</infAdProd></det>
<total><ICMSTot><vBC>1000.00</vBC><vICMS>180.00</vICMS><vFCP>0.00</vFCP><vBCST>600.00</vBCST><vST>20.00</vST><vProd>1080.00</vProd><vFrete>0.00</vFrete><vDesc>0.00</vDesc><vIPI>50.00</vIPI><vPIS>16.50</vPIS><vCOFINS>76.00</vCOFINS><vNF>1150.00</vNF></ICMSTot></total>
<infAdic><infCpl>Entrega pela manha. Pedido de compra: 12/004581. Obrigado.</infCpl></infAdic></infNFe></NFe>
<protNFe versao="4.00"><infProt><chNFe>${KEY}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`

export const EVENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><evento versao="1.00"><infEvento Id="ID110111${KEY}01"><CNPJ>99888777000166</CNPJ><chNFe>${KEY}</chNFe><dhEvento>2026-12-11T10:00:00-03:00</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><detEvento versao="1.00"><descEvento>Cancelamento</descEvento><xJust>Erro no pedido, nota de teste</xJust></detEvento></infEvento></evento>
<retEvento versao="1.00"><infEvento><cStat>135</cStat><chNFe>${KEY}</chNFe><tpEvento>110111</tpEvento></infEvento></retEvento></procEventoNFe>`
